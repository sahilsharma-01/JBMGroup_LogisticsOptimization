import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ConnectionBar from '../components/ConnectionBar'
import { api, serverInfo } from '../data/api'
import { computeRoi, DEFAULT_LANES, OPERATING_DAYS } from '../engine/roi'
import { inr } from '../components/loadplanner/format'

const MIN_TRIPS = 20 // below this, averages are anecdotes, not evidence
const LANES_KEY = 'jbm.loadiq.roiInputs.v1'

const BASE_INPUTS = {
  lanes: DEFAULT_LANES,
  manualFillPct: '',
  incidentsAvoidedPerYear: 0,
  costPerIncidentInr: 0,
  damageBaselineInr: 0,
  damageReductionPct: 0,
  annualRunCostInr: 7000000,
  oneTimeCostInr: 4000000,
}
// Showcase only: illustrative incident and damage figures, flagged on screen.
const DEMO_INPUTS = { ...BASE_INPUTS, incidentsAvoidedPerYear: 6, costPerIncidentInr: 300000, damageBaselineInr: 4000000, damageReductionPct: 20 }

const fmt = (v, dp = 1, suffix = '%') => (v == null ? '—' : `${v.toFixed(dp)}${suffix}`)

function Kpi({ label, value, hint }) {
  return (
    <div className="rs-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  )
}

function NumberInput({ label, value, onChange, hint }) {
  return (
    <label className="rs-field">
      <span>{label}</span>
      <input type="number" min="0" value={value} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      {hint && <small>{hint}</small>}
    </label>
  )
}

function loadInputs() {
  try { return JSON.parse(localStorage.getItem(LANES_KEY)) } catch { return null }
}

export default function Results() {
  const [m, setM] = useState(null)
  const [error, setError] = useState(null)
  // Inputs count as the user's own only if they differ from the untouched defaults.
  const hadSavedInputs = useRef(JSON.stringify(loadInputs() ?? BASE_INPUTS) !== JSON.stringify(BASE_INPUTS))
  const [inputs, setInputs] = useState(() => loadInputs() || BASE_INPUTS)
  const [demo, setDemo] = useState(false)
  useEffect(() => {
    serverInfo().then(i => {
      if (!i.demo) return
      setDemo(true)
      if (!hadSavedInputs.current) setInputs(DEMO_INPUTS)
    })
  }, [])

  const load = useCallback(() => {
    serverInfo().then(i => {
      if (!i.demo) return
      setDemo(true)
      if (!hadSavedInputs.current) { hadSavedInputs.current = true; setInputs(DEMO_INPUTS) }
    })
    api.metrics().then(d => { setM(d); setError(null) }).catch(err => setError(err.message))
  }, [])
  useEffect(load, [load])
  useEffect(() => { try { localStorage.setItem(LANES_KEY, JSON.stringify(inputs)) } catch { /* ignore */ } }, [inputs])

  const set = key => v => setInputs(s => ({ ...s, [key]: v }))
  const setLane = (i, key, v) => setInputs(s => ({ ...s, lanes: s.lanes.map((l, j) => (j === i ? { ...l, [key]: v } : l)) }))

  // Measured Phase-0 manual fill beats the engine's modelled baseline whenever it has been entered.
  const manualFill = inputs.manualFillPct !== '' ? inputs.manualFillPct : m?.avgBaselineCubePct
  const plannedFill = m?.avgCubePct
  const roi = useMemo(() => computeRoi({ ...inputs, manualFillPct: manualFill, plannedFillPct: plannedFill }),
    [inputs, manualFill, plannedFill])

  const tripsPerYear = inputs.lanes.reduce((s, l) => s + (Number(l.tripsPerDay) || 0), 0) * OPERATING_DAYS
  const stopsPerYear = m?.trips ? (m.wrongUnitsStopped / m.trips) * tripsPerYear : null

  return (
    <div className="rs-wrap">
      <ConnectionBar onChange={load} />
      <header className="rs-head">
        <div>
          <h1>Measured results</h1>
          <p>From closed trucks on the plant server. Nothing on this page is assumed except the inputs you type.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load}>Refresh</button>
      </header>

      {demo && (
        <p className="rs-note" role="note">
          Showcase data: 3 simulated pilot weeks at J2. Plans, scans and summaries run through the real engine and dock rules;
          loader behaviour, OEM incident counts and damage figures are illustrative.
        </p>
      )}
      {error && <p className="rs-note bad" role="alert">Could not load metrics: {error}</p>}
      {m && m.trips < MIN_TRIPS && (
        <p className="rs-note">Only {m.trips} closed truck(s). Treat averages as indicative until at least {MIN_TRIPS} trucks are closed.</p>
      )}

      {m && (
        <section className="rs-kpis" aria-label="Pilot KPIs">
          <Kpi label="Trucks closed" value={m.trips} hint={`${m.openPlans} still at the dock`} />
          <Kpi label="Deck fill, LoadIQ plan" value={fmt(m.avgCubePct)} hint={`modelled manual: ${fmt(m.avgBaselineCubePct)}`} />
          <Kpi label="Wrong / extra units stopped" value={m.wrongUnitsStopped} hint="wrong type, extra, or re-scanned asset" />
          <Kpi label="Scan compliance" value={fmt(m.scanCompliancePct)} hint={`${m.overrides} loaded without scan`} />
          <Kpi label="Units left behind" value={m.unitsLeftBehind} />
          <Kpi label="Truck at dock" value={fmt(m.avgDockMinutes, 0, ' min')} hint="truck assigned → closed (the J2 bottleneck)" />
          <Kpi label="Check-to-close" value={fmt(m.avgLoadingMinutes, 0, ' min')} hint="first scan (incl. staging) → close" />
          <Kpi label="Plan vs weighbridge" value={fmt(m.meanAbsGvwErrorPct)} hint={`mean abs error, ${m.weighbridgeSamples} truck(s)`} />
        </section>
      )}

      {m?.weekly?.length > 1 && (
        <section aria-label="Weekly trend">
          <h2>Week by week</h2>
          <table className="rs-table">
            <thead><tr><th>Week of</th><th>Trucks</th><th>Deck fill</th><th>Checked at staging</th><th>Loaded without scan</th><th>Wrong units stopped</th><th>Truck at dock</th></tr></thead>
            <tbody>
              {m.weekly.map(w => (
                <tr key={w.weekOf}>
                  <td>{new Date(w.weekOf).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
                  <td>{w.trips}</td>
                  <td>{fmt(w.avgCubePct)}</td>
                  <td>{fmt(w.stagedPct, 0)}</td>
                  <td>{fmt(w.overridePct)}</td>
                  <td>{w.wrongUnitsStopped}</td>
                  <td>{fmt(w.avgDockMinutes, 0, ' min')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="rs-roi" aria-label="ROI calculator">
        <h2>ROI from measured data</h2>
        <div className="rs-roi-grid">
          <div>
            <h3>Lanes</h3>
            <table className="rs-table">
              <thead><tr><th>Lane</th><th>Trips / day</th><th>₹ / trip</th><th>Billing</th><th>Trips saved / yr</th><th>Saving / yr</th></tr></thead>
              <tbody>
                {inputs.lanes.map((l, i) => (
                  <tr key={l.id}>
                    <td><input aria-label="Lane name" value={l.name} onChange={e => setLane(i, 'name', e.target.value)} /></td>
                    <td><input aria-label="Trips per day" type="number" min="0" value={l.tripsPerDay} onChange={e => setLane(i, 'tripsPerDay', Number(e.target.value))} /></td>
                    <td><input aria-label="Cost per trip" type="number" min="0" value={l.costPerTripInr} onChange={e => setLane(i, 'costPerTripInr', Number(e.target.value))} /></td>
                    <td>
                      <select aria-label="Billing" value={l.billing} onChange={e => setLane(i, 'billing', e.target.value)}>
                        <option value="per-trip">Per trip</option>
                        <option value="fixed-monthly">Fixed monthly</option>
                      </select>
                    </td>
                    <td>{roi.lanes[i].tripsSaved.toLocaleString('en-IN')}</td>
                    <td>{inr(roi.lanes[i].savingsInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="lb-link-btn"
              onClick={() => setInputs(s => ({ ...s, lanes: [...s.lanes, { id: `L${Date.now()}`, name: 'New lane', tripsPerDay: 0, costPerTripInr: 0, billing: 'per-trip' }] }))}>
              + Add lane
            </button>
          </div>

          <div className="rs-fields">
            <NumberInput label="Manual deck fill % (Phase-0 measurement)" value={inputs.manualFillPct} onChange={set('manualFillPct')}
              hint={`Blank uses modelled manual baseline (${fmt(m?.avgBaselineCubePct)}). Measure real trucks before quoting.`} />
            {demo && <p className="rs-field-note">Incident and damage inputs below are demo assumptions.</p>}
            <NumberInput label="OEM incidents avoided / yr" value={inputs.incidentsAvoidedPerYear} onChange={set('incidentsAvoidedPerYear')}
              hint={stopsPerYear != null ? `Pilot rate scaled to all lanes above: ${Math.round(stopsPerYear).toLocaleString('en-IN')} wrong units stopped / yr. Most would be caught later; only some become debit notes.` : 'Needs closed trucks.'} />
            <NumberInput label="₹ per incident (debit note)" value={inputs.costPerIncidentInr} onChange={set('costPerIncidentInr')} hint="From the last 12 months of customer debit notes." />
            <NumberInput label="Transit damage cost / yr (₹)" value={inputs.damageBaselineInr} onChange={set('damageBaselineInr')} />
            <NumberInput label="Damage reduction %" value={inputs.damageReductionPct} onChange={set('damageReductionPct')} />
            <NumberInput label="Run cost / yr (₹)" value={inputs.annualRunCostInr} onChange={set('annualRunCostInr')} hint="Team, devices, hosting." />
            <NumberInput label="One-time cost (₹)" value={inputs.oneTimeCostInr} onChange={set('oneTimeCostInr')} hint="Build, tablets, scanners, tag printing." />
          </div>
        </div>

        <div className="rs-roi-out" aria-live="polite">
          <Kpi label="Trip reduction" value={fmt(roi.tripReductionPct)} hint={`manual ${fmt(manualFill)} → plan ${fmt(plannedFill)}`} />
          <Kpi label="Freight" value={inr(roi.freightInr)} />
          <Kpi label="Incidents" value={inr(roi.incidentsInr)} />
          <Kpi label="Damage" value={inr(roi.damageInr)} />
          <Kpi label="Net / yr" value={inr(roi.netInr)} />
          <Kpi label="Payback" value={roi.paybackMonths == null ? 'No payback' : `${roi.paybackMonths.toFixed(1)} months`} />
        </div>
      </section>

      {m?.recent.length > 0 && (
        <section aria-label="Recent trucks">
          <h2>Recent trucks</h2>
          <table className="rs-table">
            <thead><tr><th>Closed</th><th>Truck</th><th>Lane</th><th>Loaded</th><th>Fill</th><th>Stopped</th><th>No-scan</th><th>WB error</th><th>At dock</th><th>Notes</th></tr></thead>
            <tbody>
              {m.recent.map(t => (
                <tr key={t.id}>
                  <td>{new Date(t.closedAt).toLocaleString()}</td>
                  <td>{t.truckReg}</td>
                  <td>{t.lane}</td>
                  <td>{t.summary.unitsLoaded}/{t.summary.unitsPlanned}</td>
                  <td>{fmt(t.summary.cubePct, 0)}</td>
                  <td>{t.summary.wrongUnitsStopped}</td>
                  <td>{t.summary.overrides}</td>
                  <td>{fmt(t.summary.gvwErrorPct)}</td>
                  <td>{fmt(t.summary.dockMinutes, 0, ' min')}</td>
                  <td>{t.summary.notes || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
