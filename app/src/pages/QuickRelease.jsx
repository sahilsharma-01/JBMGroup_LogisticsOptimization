import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConnectionBar from '../components/ConnectionBar'
import { api, serverInfo } from '../data/api'
import { parseSapDeliveries } from '../data/sapImport'
import { packagingMasters } from '../components/loadplanner/SapImportPanel'
import { buildCustomUnit } from '../components/loadplanner/LoadBuilderPanel'
import { buildDockSnapshot } from '../components/loadplanner/ReleasePanel'
import { planFleetSplit } from '../engine/loadPlan'
import { vehicleTypes, getVehicleType, getPart, getCustomer } from '../data/seedData'
import { PLANNER_STORE_KEY } from '../data/plannerStore'
import { DEFAULT_LANES } from '../engine/roi'

// ============================================================================
// QUICK RELEASE — the everyday planner screen
// ----------------------------------------------------------------------------
// One SAP file in, every truck for the shift out. Deliveries are grouped by
// ship-to; a ship-to with a saved standard pattern gets its truck class and
// lane automatically, is solved (split over several trucks if needed) and is
// pre-ticked for release. Only exceptions need a human: no pattern yet,
// predicted overload, or units that cannot be placed. Those open in the 3D
// planner.
// ============================================================================

const SOLVE = { enforceLifo: false, allowStacking: true, allowRotation: true, allowVoidRecovery: true, uncertainty: false }

function groupByShipTo(entries) {
  const groups = new Map()
  entries.forEach(e => {
    const key = (e.shipTo || `DELIVERY ${e.sapRef}`).toUpperCase()
    const g = groups.get(key) || { key, shipTo: e.shipTo ? e.shipTo.toUpperCase() : null, entries: [] }
    g.entries.push(e)
    groups.set(key, g)
  })
  return [...groups.values()]
}

// First guess for a new customer: smallest class whose payload and ~60% of deck
// volume cover the goods. One solve per group keeps a 30-group shift import fast;
// the planner can change it and save the choice as the pattern.
function suggestVehicle(entries) {
  const m3 = entries.reduce((s, e) => s + (e.lengthMm * e.widthMm * e.heightMm / 1e9) * e.qty, 0)
  const kg = entries.reduce((s, e) => s + (Number(e.cargoKg) + Number(e.tareKg)) * e.qty, 0)
  const bySize = [...vehicleTypes].sort((a, b) => a.volumeCuM - b.volumeCuM)
  return (bySize.find(v => v.volumeCuM * 0.6 >= m3 && v.payloadKg >= kg) || bySize.at(-1)).id
}

function solveGroup(group, vehicleId) {
  const built = group.entries.map(buildCustomUnit)
  const helpers = { getPart: id => built.find(u => u.part.id === id)?.part || getPart(id), getCustomer }
  const orders = built.map(u => u.order)
  const chosen = vehicleId || suggestVehicle(group.entries)
  const vt = getVehicleType(chosen)
  const split = planFleetSplit(vt, orders, helpers, SOLVE)
  const ok = split.complete && split.trips.every(t => t.axleCompliant)
  // The split is greedy, truck by truck. If it uses more trucks than the provable
  // lower bound, a person should look before paying for the extra truck.
  const minTrucks = split.trips[0]?.plan.bounds?.minVehicles ?? split.trips.length
  return { vehicleId: chosen, vehicleType: vt, split, ok, minTrucks, review: split.trips.length > minTrucks }
}

export default function QuickRelease({ onNavigate }) {
  const [entries, setEntries] = useState([])
  const [importInfo, setImportInfo] = useState(null)
  const [patterns, setPatterns] = useState([])
  const [overrides, setOverrides] = useState({}) // per group: { vehicleId, lane }
  const [selected, setSelected] = useState({})
  const [released, setReleased] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [demo, setDemo] = useState(false)
  useEffect(() => { serverInfo().then(i => setDemo(!!i.demo)) }, [])
  const solveCache = useRef(new Map()) // `${group}|${vehicle}` → solved trips; cleared on each import

  const loadPatterns = useCallback(() => {
    serverInfo().then(i => setDemo(!!i.demo))
    api.listPatterns().then(p => { setPatterns(p); setError(null) }).catch(err => setError(`Patterns unavailable: ${err.message}`))
  }, [])
  useEffect(loadPatterns, [loadPatterns])

  const importText = (text, name) => {
    const r = parseSapDeliveries(text, packagingMasters())
    solveCache.current.clear()
    setEntries(r.entries)
    setImportInfo({ file: name, ...r })
    setSelected({})
    setReleased({})
  }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) importText(await file.text(), file.name)
  }

  const loadDemoShift = async () => {
    const name = 'sap_deliveries_J2_shiftA.csv'
    const res = await fetch(`${import.meta.env.BASE_URL}demo/${name}`)
    if (res.ok) importText(await res.text(), name)
    else setError('Demo SAP file not found')
  }

  const rows = useMemo(() => groupByShipTo(entries).map(g => {
    const pattern = g.shipTo ? patterns.find(p => p.shipTo === g.shipTo) : null
    const ov = overrides[g.key] || {}
    const want = ov.vehicleId || pattern?.vehicleId || suggestVehicle(g.entries)
    const cacheKey = `${g.key}|${want}`
    if (!solveCache.current.has(cacheKey)) solveCache.current.set(cacheKey, solveGroup(g, want))
    const solved = solveCache.current.get(cacheKey)
    return {
      ...g, pattern, ...solved,
      lane: ov.lane ?? pattern?.lane ?? '',
      deliveries: [...new Set(g.entries.map(e => e.sapRef))],
      units: g.entries.reduce((s, e) => s + e.qty, 0),
    }
  }), [entries, patterns, overrides])

  // Pattern-matched, clean groups are pre-ticked; the planner only looks at the rest.
  const isTicked = r => selected[r.key] ?? (Boolean(r.pattern) && r.ok && !r.review)
  const releasable = rows.filter(r => isTicked(r) && r.ok && r.lane && !released[r.key])

  const setOv = (key, patch) => setOverrides(o => ({ ...o, [key]: { ...o[key], ...patch } }))

  const savePattern = async (r) => {
    try {
      await api.savePattern({ shipTo: r.shipTo, name: r.shipTo, vehicleId: r.vehicleId, lane: r.lane })
      setOverrides(o => { const n = { ...o }; delete n[r.key]; return n })
      loadPatterns()
    } catch (err) { setError(err.message) }
  }

  const openIn3D = (r) => {
    localStorage.setItem(PLANNER_STORE_KEY, JSON.stringify({ vehicleId: r.vehicleId, customEntries: r.entries, vehicleOverrides: {} }))
    onNavigate('loadPlanner')
  }

  const releaseAll = async () => {
    setBusy(true)
    setError(null)
    const done = {}
    for (const r of releasable) {
      try {
        const ids = []
        for (const t of r.split.trips) {
          const { id } = await api.releasePlan(buildDockSnapshot(t.plan, r.vehicleType, '', r.lane))
          ids.push(id)
        }
        done[r.key] = ids
      } catch (err) {
        setError(`${r.key}: ${err.message}`)
        break
      }
    }
    setReleased(x => ({ ...x, ...done }))
    setBusy(false)
  }

  const exceptions = rows.filter(r => !r.pattern || !r.ok || r.review).length

  return (
    <div className="qr-wrap">
      <ConnectionBar onChange={loadPatterns} />
      <header className="qr-head">
        <div>
          <h1>Quick release</h1>
          <p>Import the shift&apos;s SAP deliveries. Customers with a standard pattern release in one click; only exceptions need the 3D planner.</p>
        </div>
        <div className="qr-head-actions">
        {demo && <button type="button" className="btn btn-secondary" onClick={loadDemoShift}>Load demo shift (J2, Shift A)</button>}
        <label className="btn btn-primary qr-import">
          Import SAP deliveries (CSV)
          <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={onFile} className="visually-hidden" />
        </label>
        </div>
      </header>

      {importInfo && (
        <p className={`rs-note ${importInfo.errors.length ? '' : 'ok'}`} role="status">
          {importInfo.file}: {importInfo.entries.length} line(s), {importInfo.deliveries.length} deliveries, {rows.length} ship-to group(s), {exceptions} need attention.
          {importInfo.errors.length > 0 && ` ${importInfo.errors.length} row(s) rejected: ${importInfo.errors.slice(0, 3).join(' ')}`}
        </p>
      )}
      {error && <p className="rs-note bad" role="alert">{error}</p>}

      {rows.length > 0 && (
        <>
          <table className="rs-table qr-table">
            <thead>
              <tr><th aria-label="Release" /><th>Ship-to</th><th>Deliveries</th><th>Units</th><th>Truck class</th><th>Lane</th><th>Trucks · fill</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const done = released[r.key]
                return (
                  <tr key={r.key} className={done ? 'done' : !r.ok || !r.pattern || r.review ? 'attention' : ''}>
                    <td>
                      <input type="checkbox" aria-label={`Release ${r.key}`} checked={!!done || (isTicked(r) && r.ok)}
                        disabled={!!done || !r.ok} onChange={e => setSelected(s => ({ ...s, [r.key]: e.target.checked }))} />
                    </td>
                    <td><strong>{r.key}</strong>{r.pattern && <small>Pattern: {r.pattern.name}</small>}</td>
                    <td>{r.deliveries.join(', ')}</td>
                    <td>{r.units}</td>
                    <td>
                      <select aria-label="Truck class" value={r.vehicleId} disabled={!!done} onChange={e => setOv(r.key, { vehicleId: e.target.value })}>
                        {vehicleTypes.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <input aria-label="Lane" list="qr-lanes" value={r.lane} disabled={!!done} placeholder="Lane"
                        onChange={e => setOv(r.key, { lane: e.target.value })} />
                    </td>
                    <td>{r.split.trips.map(t => `${t.plan.kpi.cubeOccupancyPct.toFixed(0)}%`).join(' · ') || '—'}</td>
                    <td>
                      {done ? `Released: ${done.join(', ')}`
                        : !r.split.complete ? `${r.split.unplaced.reduce((s, o) => s + (o.bins || 0), 0)} unit(s) cannot be placed`
                          : !r.ok ? 'Predicted overload'
                            : r.review ? `${r.split.trips.length} trucks; at least ${r.minTrucks} needed. Review in 3D`
                              : !r.pattern ? 'No pattern yet'
                              : !r.lane ? 'Lane missing' : 'Ready'}
                    </td>
                    <td className="qr-actions">
                      {!done && r.shipTo && (!r.pattern || r.pattern.vehicleId !== r.vehicleId || (r.pattern.lane || '') !== r.lane) && (
                        <button type="button" className="lb-link-btn" disabled={!r.lane} onClick={() => savePattern(r)}>Save as pattern</button>
                      )}
                      {!done && <button type="button" className="lb-link-btn" onClick={() => openIn3D(r)}>Open in 3D</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <datalist id="qr-lanes">{DEFAULT_LANES.map(l => <option key={l.id} value={l.name} />)}</datalist>
          <div className="qr-footer">
            <button type="button" className="btn btn-primary btn-lg" disabled={busy || releasable.length === 0} onClick={releaseAll}>
              {busy ? 'Releasing…' : `Release ${releasable.reduce((s, r) => s + r.split.trips.length, 0)} truck(s)`}
            </button>
            <span>Truck registrations are assigned at the dock when each truck arrives.</span>
          </div>
        </>
      )}
    </div>
  )
}
