import { useState } from 'react'
import { api } from '../../data/api'
import { getUnitBarcode, stacksOf } from '../../data/labels'
import { DEFAULT_LANES } from '../../engine/roi'

export function buildDockSnapshot(plan, vehicleType, truckReg, lane) {
  const stacks = stacksOf(plan.loadSequence)
  return {
    truckReg,
    lane,
    vehicleId: vehicleType.id,
    vehicleName: vehicleType.name,
    units: plan.loadSequence.map(p => ({
      huId: p.huId,
      seq: p.loadSeq,
      bay: Number(p.address.match(/BAY (\d+)/)?.[1] || 0),
      label: getUnitBarcode(p),
      assetType: p.assetType,
      partNo: p.partNo,
      partName: p.partName,
      address: p.address,
      forkliftSide: p.forkliftSide,
      grossKg: Math.round(p.grossKg),
      sapRef: p.sapRef && p.sapRef !== '—' ? p.sapRef : null,
      stackId: stacks.get(p.huId)?.stackId || null,
      stackLabel: stacks.get(p.huId)?.label || null,
    })),
    kpi: {
      cubePct: plan.kpi.cubeOccupancyPct,
      baselineCubePct: plan.baseline?.kpi.cubeOccupancyPct ?? null,
      unitsOffered: plan.kpi.unitsOffered,
      unitsPlaced: plan.kpi.unitsPlaced,
      baselineUnitsPlaced: plan.baseline?.kpi.unitsPlaced ?? null,
      predictedGvwKg: plan.distribution.grossVehicleKg,
      cargoKg: plan.distribution.cargoMassKg,
      axleCompliant: plan.distribution.axleCompliant,
    },
    deliveries: [...new Set(plan.loadSequence.map(p => p.sapRef).filter(r => r && r !== '—'))],
  }
}

// Indian registration, loosely: state code, RTO number, series, number (HR55AB1234, DL1LX0001).
export const REG_RE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/

export default function ReleasePanel({ plan, vehicleType, onNavigate }) {
  const [truckReg, setTruckReg] = useState('')
  const [lane, setLane] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  const empty = !plan || plan.empty
  const reg = truckReg.toUpperCase().replace(/[\s-]/g, '')
  // Blank is fine: market trucks are often unknown at planning time, the dock assigns on arrival.
  const regOk = reg === '' || REG_RE.test(reg)
  const overload = !empty && !plan.distribution.axleCompliant
  const leftBehind = empty ? 0 : plan.kpi.unitsRejected

  const release = async (e) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const { id } = await api.releasePlan(buildDockSnapshot(plan, vehicleType, reg, lane.trim()))
      setMsg({ tone: 'ok', text: `Released as ${id}. The dock tablet can open it now.`, id })
      setTruckReg('')
    } catch (err) {
      setMsg({ tone: 'bad', text: `Not released: ${err.message}` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="release-panel" onSubmit={release}>
      <label>
        <span>Truck registration (optional, dock can assign)</span>
        <input value={truckReg} onChange={e => setTruckReg(e.target.value)} placeholder="HR55AB1234"
          aria-invalid={!regOk} />
      </label>
      <label>
        <span>Lane</span>
        <input value={lane} onChange={e => setLane(e.target.value)} list="lane-options" placeholder="J2 → Tata Sanand (FTL)" required />
        <datalist id="lane-options">{DEFAULT_LANES.map(l => <option key={l.id} value={l.name} />)}</datalist>
      </label>
      {overload && <p className="release-warn bad">Predicted axle / GVW overload. Fix the load or pick a bigger truck before release.</p>}
      {leftBehind > 0 && <p className="release-warn">{leftBehind} unit(s) do not fit and will not be on this truck.</p>}
      <button type="submit" className="btn btn-primary" disabled={empty || overload || !regOk || busy}>
        {busy ? 'Releasing…' : 'Release to Dock'}
      </button>
      {msg && (
        <p className={`release-msg ${msg.tone}`} role="status">
          {msg.text}{' '}
          {msg.id && <button type="button" className="lb-link-btn" onClick={() => onNavigate?.('dock')}>Open Dock →</button>}
        </p>
      )}
    </form>
  )
}
