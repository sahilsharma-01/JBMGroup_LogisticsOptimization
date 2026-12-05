import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConnectionBar from '../components/ConnectionBar'
import {
  api, cachePlan, cachedPlans, flushOutbox, getCachedPlan, getConn, newEventId, pendingEvents, queueEvents,
} from '../data/api'
import { deriveState, evaluateScan, nextUnit, progress, remainingByType } from '../engine/dockScan'
import { packagingMasters } from '../components/loadplanner/SapImportPanel'
import { REG_RE } from '../components/loadplanner/ReleasePanel'
import LabelSheet, { labelsNeeded } from '../components/LabelSheet'

const STATION_KEY = 'jbm.loadiq.station.v1'
const STATIONS = [
  { id: 'staging', label: 'Staging lane', hint: 'Check units while the previous truck loads. Any order.' },
  { id: 'dock', label: 'Dock door', hint: 'Check units as they go on, in loading order.' },
]

const OVERRIDE_REASONS = ['Label / tag damaged', 'Tag missing on asset', 'Scanner fault', 'Supervisor instruction']

// Short tones: a loader with a forklift in a noisy dock hears the result before reading it.
function beep(ok) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    const ctx = new Ctx()
    const osc = ctx.createOscillator()
    osc.frequency.value = ok ? 880 : 220
    osc.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (ok ? 0.12 : 0.45))
    osc.onended = () => ctx.close()
  } catch { /* audio unavailable */ }
}

function PlanList({ onOpen }) {
  const [plans, setPlans] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    api.listPlans('released')
      .then(list => { setPlans(list); setError(null); list.forEach(cachePlan) })
      .catch(err => {
        setError(err.message)
        setPlans(cachedPlans().filter(p => p.status === 'released'))
      })
  }, [])
  useEffect(load, [load])

  return (
    <section className="dk-list" aria-label="Trucks to load">
      <div className="dk-list-head">
        <h2>Trucks to load</h2>
        <button type="button" className="btn btn-secondary" onClick={load}>Refresh</button>
      </div>
      {error && <p className="dk-note">Showing plans saved on this tablet ({error}).</p>}
      {plans === null && <p className="dk-note">Loading…</p>}
      {plans?.length === 0 && <p className="dk-note">No released plans. The planner releases trucks from the Planner page.</p>}
      <ul>
        {plans?.map(p => (
          <li key={p.id}>
            <button type="button" className="dk-plan-card" onClick={() => onOpen(p.id)}>
              <strong>{p.truckReg || 'Truck not assigned'}</strong>
              <span>{p.lane}</span>
              <span>{p.vehicleName} · {p.units.length} units</span>
              <small>{p.id} · {new Date(p.createdAt).toLocaleTimeString()}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function CloseTruck({ plan, state, pending, onClosed, onCancel }) {
  const [weighbridgeKg, setWeighbridgeKg] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const remaining = plan.units.length - Object.keys(state.loaded).length

  const close = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    // Closing must see every scan, so the outbox has to be empty first.
    const left = await flushOutbox()
    if (left > 0) {
      setBusy(false)
      setError(`${left} scan(s) not yet synced. Reconnect to the plant server, then close.`)
      return
    }
    try {
      const { summary } = await api.closePlan(plan.id, { weighbridgeKg: weighbridgeKg ? Number(weighbridgeKg) : null, notes })
      onClosed(summary)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="dk-close" onSubmit={close}>
      <h3>Close truck</h3>
      {remaining > 0 && <p className="dk-warn">{remaining} unit(s) not loaded will be recorded as left behind.</p>}
      <label>
        <span>Weighbridge gross (kg), optional</span>
        <input inputMode="numeric" pattern="\d*" value={weighbridgeKg} onChange={e => setWeighbridgeKg(e.target.value.replace(/\D/g, ''))} />
      </label>
      <label>
        <span>Notes</span>
        <input value={notes} maxLength={500} onChange={e => setNotes(e.target.value)} />
      </label>
      {error && <p className="dk-warn" role="alert">{error}</p>}
      {pending > 0 && <p className="dk-note">{pending} scan(s) will sync before closing.</p>}
      <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
        {busy ? 'Closing…' : 'Close & dispatch'}
      </button>
      <button type="button" className="btn btn-lg" onClick={onCancel} disabled={busy}>Keep loading</button>
    </form>
  )
}

const mergeEvents = (...lists) => {
  const seen = new Set()
  return lists.flat().filter(e => !seen.has(e.id) && seen.add(e.id))
}

function LoadTruck({ planId, onExit, setPending }) {
  const [plan, setPlan] = useState(() => getCachedPlan(planId))
  const [events, setEvents] = useState(() => mergeEvents(getCachedPlan(planId)?.events || [], pendingEvents(planId)))
  const [code, setCode] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [overrideFor, setOverrideFor] = useState(null)
  const [closing, setClosing] = useState(false)
  const [closed, setClosed] = useState(null)
  const [station, setStation] = useState(() => localStorage.getItem(STATION_KEY) || 'staging')
  const [regDraft, setRegDraft] = useState('')
  const [showLabels, setShowLabels] = useState(false)
  const inputRef = useRef(null)

  const knownTypes = useMemo(() => packagingMasters().map(m => m.id), [])

  useEffect(() => {
    api.getPlan(planId)
      .then(p => {
        setPlan(p)
        // Server log plus anything this tablet has not synced yet.
        setEvents(mergeEvents(p.events, pendingEvents(planId)))
      })
      .catch(() => { /* offline: keep cached copy */ })
  }, [planId])

  // Keep the tablet's copy current so the truck can be reopened offline.
  useEffect(() => { if (plan) cachePlan({ ...plan, events }) }, [plan, events])

  const state = useMemo(() => deriveState(events), [events])
  const next = plan ? nextUnit(plan, state) : null
  const prog = plan ? progress(plan, state) : { done: 0, total: 0, pct: 0 }

  // The dock may assign the truck after release; the latest truck event wins.
  const truckReg = [...events].reverse().find(e => e.type === 'truck')?.code || plan?.truckReg || null

  const record = useCallback((partials) => {
    const at = new Date().toISOString()
    const by = getConn().user || 'unknown'
    const evs = [partials].flat().map(pt => ({ id: newEventId(), at, by, station, ...pt }))
    setEvents(list => [...list, ...evs])
    queueEvents(planId, evs)
    setPending(pendingEvents(planId).length)
    flushOutbox().then(setPending)
  }, [planId, setPending, station])

  // Hardware scanners type into whatever has focus, so keep it on the scan box.
  useEffect(() => { if (!closing && !overrideFor) inputRef.current?.focus() }, [plan, overrideFor, closing, feedback, truckReg])
  useEffect(() => { localStorage.setItem(STATION_KEY, station) }, [station])
  // Print after the label sheet has rendered, then hide it again.
  useEffect(() => {
    if (!showLabels) return
    const t = setTimeout(() => { window.print(); setShowLabels(false) }, 50)
    return () => clearTimeout(t)
  }, [showLabels])

  if (!plan) return <p className="dk-note">This plan is not on this tablet and the server is unreachable.</p>

  if (closed) {
    return (
      <section className="dk-done">
        <h2>{truckReg} closed</h2>
        <p>{closed.unitsLoaded}/{closed.unitsPlanned} loaded · {closed.overrides} override(s) · {closed.wrongUnitsStopped} wrong unit(s) stopped</p>
        {closed.gvwErrorPct != null && <p>Weighbridge vs plan: {closed.gvwErrorPct.toFixed(1)}%</p>}
        <button type="button" className="btn btn-primary btn-lg" onClick={onExit}>Next truck</button>
      </section>
    )
  }

  const onScan = (e) => {
    e.preventDefault()
    const r = evaluateScan(plan, state, code, knownTypes, { station })
    setCode('')
    if (r.kind === 'empty') return
    beep(r.ok)
    if (r.ok) {
      const scanned = code.trim().toUpperCase()
      record(r.huIds.map(huId => ({ type: 'load', huId, assetId: r.assetId, code: scanned, method: r.method, kind: r.kind })))
      setFeedback({ tone: r.warning ? 'warn' : 'ok', text: r.message, detail: r.warning })
    } else {
      record({ type: 'reject', code: code.trim().toUpperCase(), kind: r.kind, huId: r.huId })
      setFeedback({ tone: 'bad', text: r.message })
    }
  }

  const confirmOverride = (reason) => {
    record({ type: 'load', huId: overrideFor.huId, method: 'override', kind: 'override', reason })
    setFeedback({ tone: 'warn', text: `#${overrideFor.seq} loaded without scan (${reason}).` })
    setOverrideFor(null)
  }

  const lastLoaded = [...events].reverse().find(e => e.type === 'load' && state.loaded[e.huId])
  const undo = () => {
    if (!lastLoaded) return
    const u = plan.units.find(x => x.huId === lastLoaded.huId)
    if (!window.confirm(`Take #${u.seq} (${u.label}) back off the truck?`)) return
    record({ type: 'unload', huId: lastLoaded.huId, kind: 'undo' })
    setFeedback({ tone: 'warn', text: `#${u.seq} marked as not loaded.` })
  }

  const assignTruck = (e) => {
    e.preventDefault()
    const reg = regDraft.toUpperCase().replace(/[\s-]/g, '')
    if (!REG_RE.test(reg)) { setFeedback({ tone: 'bad', text: `"${regDraft}" is not a valid registration.` }); return }
    record({ type: 'truck', code: reg, kind: 'assign' })
    setFeedback({ tone: 'ok', text: `Truck ${reg} assigned.` })
  }

  const byType = remainingByType(plan, state)
  const labelCount = labelsNeeded(plan).length

  return (
    <div className="dk-load">
      {showLabels && <LabelSheet plan={{ ...plan, truckReg }} />}
      <header className="dk-load-head">
        <button type="button" className="btn btn-secondary" onClick={onExit}>← Trucks</button>
        <div>
          <strong>{truckReg || 'Truck not assigned'}</strong>
          <span>{plan.lane} · {plan.vehicleName}</span>
        </div>
        <div className="dk-progress" role="progressbar" aria-valuemin={0} aria-valuemax={prog.total} aria-valuenow={prog.done}
          aria-label="Units loaded">
          <span>{prog.done} / {prog.total}</span>
          <div><div style={{ width: `${prog.pct}%` }} /></div>
        </div>
      </header>

      <div className="dk-station" role="radiogroup" aria-label="Where is this tablet?">
        {STATIONS.map(s => (
          <button key={s.id} type="button" role="radio" aria-checked={station === s.id}
            className={`dk-station-btn ${station === s.id ? 'active' : ''}`} onClick={() => setStation(s.id)}>
            <strong>{s.label}</strong><span>{s.hint}</span>
          </button>
        ))}
        <button type="button" className="btn btn-secondary" onClick={() => setShowLabels(true)} disabled={labelCount === 0}>
          Print {labelCount} label(s)
        </button>
      </div>

      {!truckReg && (
        <form className="dk-assign" onSubmit={assignTruck}>
          <label htmlFor="dk-reg">Truck at the dock: scan or type the registration</label>
          <input id="dk-reg" value={regDraft} onChange={e => setRegDraft(e.target.value)} placeholder="HR55AB1234"
            autoComplete="off" autoCapitalize="characters" />
          <button type="submit" className="btn btn-primary btn-lg">Assign truck</button>
          <small>Staging checks can start before the truck arrives. Closing needs the registration.</small>
        </form>
      )}

      <div className="dk-main">
        <section className="dk-next" aria-label="Next unit">
          <ul className="dk-types" aria-label="Checked by type">
            {byType.map(t => (
              <li key={t.type} className={t.done === t.total ? 'done' : ''}><strong>{t.done}/{t.total}</strong> {t.type}</li>
            ))}
          </ul>
          {station === 'staging' ? (
            <span className="dk-next-tag">STAGING CHECK · scan in any order</span>
          ) : next ? (
            <>
              <span className="dk-next-tag">NEXT · #{next.seq}</span>
              <strong className="dk-next-addr">{next.address}</strong>
              <span className="dk-next-what">{next.assetType || next.partNo} · {next.partName}</span>
              <span className="dk-next-meta">{next.label} · forklift {next.forkliftSide} · {next.grossKg} kg</span>
            </>
          ) : (
            <strong className="dk-next-addr">All units loaded</strong>
          )}

          <form className="dk-scan" onSubmit={onScan}>
            <label htmlFor="dk-scan-input">Scan asset tag, stack label or plan label</label>
            <input id="dk-scan-input" ref={inputRef} value={code} onChange={e => setCode(e.target.value)}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="go" />
            <button type="submit" className="btn btn-primary btn-lg">Enter</button>
          </form>

          <div className={`dk-feedback ${feedback?.tone || ''}`} role="alert" aria-live="assertive">
            {feedback ? (<><strong>{feedback.text}</strong>{feedback.detail && <span>{feedback.detail}</span>}</>) : 'Ready to scan'}
          </div>

          <div className="dk-actions">
            {next && <button type="button" className="btn btn-secondary btn-lg" onClick={() => setOverrideFor(next)}>Load #{next.seq} without scan</button>}
            <button type="button" className="btn btn-secondary btn-lg" onClick={undo} disabled={!lastLoaded}>Undo last</button>
            <button type="button" className="btn btn-success btn-lg" onClick={() => setClosing(true)} disabled={!truckReg}
              title={truckReg ? undefined : 'Assign the truck first'}>Close truck</button>
          </div>

          {overrideFor && (
            <div className="dk-override" role="dialog" aria-label="Reason for loading without scan">
              <strong>Why is #{overrideFor.seq} loaded without a scan?</strong>
              <div>
                {OVERRIDE_REASONS.map(r => (
                  <button key={r} type="button" className="btn btn-secondary btn-lg" onClick={() => confirmOverride(r)}>{r}</button>
                ))}
                <button type="button" className="btn btn-lg" onClick={() => setOverrideFor(null)}>Cancel</button>
              </div>
            </div>
          )}

          {closing && (
            <CloseTruck plan={plan} state={state} pending={pendingEvents(planId).length} onCancel={() => setClosing(false)}
              onClosed={(summary) => { setPlan(p => ({ ...p, status: 'closed' })); setClosed(summary) }} />
          )}
        </section>

        <section className="dk-units" aria-label="Loading sequence">
          <table>
            <thead><tr><th>#</th><th>Where</th><th>What</th><th>Status</th></tr></thead>
            <tbody>
              {plan.units.map(u => {
                const ev = state.loaded[u.huId]
                return (
                  <tr key={u.huId} className={ev ? 'done' : next?.huId === u.huId ? 'next' : ''}>
                    <td>{u.seq}</td>
                    <td>{u.address}</td>
                    <td>{u.assetType || u.partNo}<small>{u.stackLabel || u.label}</small></td>
                    <td>{ev ? (ev.method === 'override' ? '⚠ no scan' : `✓ ${ev.assetId || ev.method}${ev.station === 'staging' ? ' (staged)' : ''}`) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}

export default function Dock() {
  const [planId, setPlanId] = useState(null)
  const [pending, setPending] = useState(() => 0)
  const [connKey, setConnKey] = useState(0)
  const onConn = useCallback(() => setConnKey(k => k + 1), [])

  useEffect(() => {
    const flush = () => flushOutbox().then(setPending)
    flush()
    const t = setInterval(flush, 10000)
    window.addEventListener('online', flush)
    return () => { clearInterval(t); window.removeEventListener('online', flush) }
  }, [])

  return (
    <div className="dk-wrap">
      <ConnectionBar pending={pending} onChange={onConn} />
      {planId
        ? <LoadTruck key={planId} planId={planId} onExit={() => setPlanId(null)} setPending={setPending} />
        : <PlanList key={connKey} onOpen={setPlanId} />}
    </div>
  )
}
