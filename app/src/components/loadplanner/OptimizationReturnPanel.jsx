import { inr } from './format'
import { computeTruckTilt } from '../../data/unitMasters'

/**
 * Right-hand Optimization & ROI panel:
 * Compares Manual Loading (Before) vs AI LoadIQ (After) using plan.baseline
 * and highlights the concrete return (volume gained, air travel cut, floor
 * footprint saved, units fitted, and what the AI specifically assisted with).
 */
export default function OptimizationReturnPanel({
  plan,
  dispatch,
  bestTruckTip,
  onPickVehicle,
}) {
  if (!plan || plan.empty) {
    return (
      <div className="opt-roi-empty">
        <strong>AI Optimization Return</strong>
        <p>Add Trolleys, Bins, or Loose cargo on the left to see Before vs. After savings.</p>
      </div>
    )
  }

  const base = plan.baseline
  const afterCube = plan.kpi.cubeOccupancyPct
  const beforeCube = base ? base.kpi.cubeOccupancyPct : afterCube
  const cubeGain = afterCube - beforeCube

  const afterAir = Math.max(0, 100 - afterCube)
  const beforeAir = Math.max(0, 100 - beforeCube)
  const airSaved = beforeAir - afterAir

  const afterPlaced = plan.kpi.unitsPlaced
  const beforePlaced = base ? base.kpi.unitsPlaced : afterPlaced
  const unitsGain = afterPlaced - beforePlaced

  const afterFloor = plan.kpi.floorUtilPct
  const beforeFloor = base ? base.kpi.floorUtilPct : afterFloor
  const floorSaved = beforeFloor - afterFloor

  const afterAxleOk = plan.distribution.axles.every(a => a.compliant) && plan.distribution.gvwOverloadKg <= 0
  const beforeAxleOk = base
    ? base.distribution.axles.every(a => a.compliant) && base.distribution.gvwOverloadKg <= 0
    : true

  const afterTilt = computeTruckTilt(plan.distribution)
  const beforeTilt = computeTruckTilt(base?.distribution || plan.distribution)
  const beforeFront = base?.distribution?.axles?.[0] || plan.distribution.axles[0]
  const afterFront = plan.distribution.axles[0]
  const beforeRear = base?.distribution?.axles?.[base.distribution.axles.length - 1] || plan.distribution.axles[plan.distribution.axles.length - 1]
  const afterRear = plan.distribution.axles[plan.distribution.axles.length - 1]

  const beforePenalty = base?.penaltyExposureInr || 0
  const afterPenalty = plan.economics?.penaltyExposureInr || 0
  const penaltySaved = Math.max(0, beforePenalty - afterPenalty)

  // Build plain-English bullets of what the algorithm actually did
  const assists = []
  if (plan.trials?.length > 0) {
    assists.push(`Evaluated ${plan.trials.length} 3D packing layouts and picked the lowest-airspace plan`)
  }
  if (unitsGain > 0) {
    assists.push(`Fitted ${unitsGain} more unit${unitsGain > 1 ? 's' : ''} onto the same truck`)
  }
  if (airSaved >= 0.5) {
    assists.push(`Cut empty air travel by ${airSaved.toFixed(1)}% (${((airSaved / 100) * plan.vehicle.deckVolumeM3).toFixed(1)} m³ recovered)`)
  }
  if (floorSaved >= 1) {
    assists.push(`Reduced deck floor footprint by ${floorSaved.toFixed(0)}% (freed space for extra cargo)`)
  }
  const rotatedCount = plan.placements.filter(p => p.rotated).length
  if (rotatedCount > 0) {
    assists.push(`Rotated ${rotatedCount} unit${rotatedCount > 1 ? 's' : ''} 90° for tighter nesting`)
  }
  const maxTier = Math.max(1, ...plan.placements.map(p => p.tier || 1))
  if (maxTier > 1) {
    assists.push(`Stacked ${maxTier} tiers high to use upper airspace`)
  }
  if (!beforeAxleOk && afterAxleOk) {
    assists.push(`Re-balanced heavy units forward to eliminate axle overload`)
  } else if (afterAxleOk) {
    assists.push(`Balanced Centre of Gravity (${plan.distribution.cogFractionPct.toFixed(0)}%) within predicted axle limits`)
  }

  // Hero headline adapts cleanly to what actually improved
  const heroTitle = airSaved >= 0.5
    ? 'Air Travel Cut'
    : floorSaved >= 1
      ? 'Deck Space Freed'
      : 'Volume Utilized'

  const heroValue = airSaved >= 0.5
    ? `−${airSaved.toFixed(1)}%`
    : floorSaved >= 1
      ? `−${floorSaved.toFixed(0)}% floor`
      : `${afterCube.toFixed(0)}%`

  const heroIsGood = airSaved >= 0.5 || floorSaved >= 1 || unitsGain > 0 || penaltySaved > 0

  return (
    <div className="roi-wrap">
      <div className="opt-col-tag output">3 · OUTPUT — Optimization Return</div>
      <div className="ste-box">
        <div><strong>Does:</strong> Shows space saved, axle loads, and truck angle.</div>
        <div><strong>How:</strong> Compares manual loading against the optimized 3D plan.</div>
        <div><strong>Solves:</strong> Proves space and safety gains before loading starts.</div>
      </div>
      <div className="roi-head">
        <strong>Before vs. After</strong>
        <span className="roi-badge">AI Assisted</span>
      </div>

      {/* The answer the plant asks for first: how many trucks, and what it saves */}
      {dispatch && (
        <div className={`roi-trucks ${dispatch.manualTrucks > dispatch.optTrucks ? 'good' : ''}`}>
          <div>
            <span>Trucks needed</span>
            <strong>{dispatch.complete ? dispatch.optTrucks : `${dispatch.optTrucks}+`}</strong>
            <small>usual way: about {dispatch.manualTrucks}</small>
          </div>
          <div>
            <span>Saved on this dispatch</span>
            <strong>{inr(dispatch.savedInr)}</strong>
            <small>{dispatch.manualTrucks > dispatch.optTrucks
              ? `${dispatch.manualTrucks - dispatch.optTrucks} truck trip${dispatch.manualTrucks - dispatch.optTrucks > 1 ? 's' : ''} less`
              : 'Same trucks; less empty air'}</small>
          </div>
        </div>
      )}

      {/* Hero Return Summary */}
      <div className="roi-hero">
        <div className="roi-hero-main">
          <span className="roi-hero-label">{heroTitle}</span>
          <strong className={heroIsGood ? 'good' : ''}>{heroValue}</strong>
        </div>
        <div className="roi-hero-sub">
          {unitsGain > 0 && <span className="roi-pill good">+{unitsGain} more units</span>}
          {cubeGain > 0.5 && <span className="roi-pill good">+{cubeGain.toFixed(1)}% volume</span>}
          {floorSaved >= 1 && <span className="roi-pill good">{floorSaved.toFixed(0)}% less floor</span>}
          {penaltySaved > 0 && <span className="roi-pill good">Saved {inr(penaltySaved)} fine</span>}
          {!heroIsGood && <span className="roi-pill">Axle &amp; fit verified</span>}
        </div>
      </div>

      {/* Before vs After Table */}
      <div className="roi-section">
        <div className="roi-table-head">
          <span>Metric</span>
          <span>Manual</span>
          <span>AI Plan</span>
        </div>

        <div className="roi-row">
          <span>Volume Used</span>
          <span className="muted">{beforeCube.toFixed(1)}%</span>
          <strong className={cubeGain > 0.1 ? 'good' : ''}>{afterCube.toFixed(1)}%</strong>
        </div>

        <div className="roi-row">
          <span>Air Travel</span>
          <span className="muted">{beforeAir.toFixed(1)}%</span>
          <strong className={airSaved > 0.1 ? 'good' : ''}>{afterAir.toFixed(1)}%</strong>
        </div>

        <div className="roi-row">
          <span>Floor Used</span>
          <span className="muted">{beforeFloor.toFixed(0)}%</span>
          <strong className={floorSaved >= 1 ? 'good' : ''}>{afterFloor.toFixed(0)}%</strong>
        </div>

        <div className="roi-row">
          <span>Units Packed</span>
          <span className="muted">{beforePlaced}/{plan.kpi.unitsOffered}</span>
          <strong className={unitsGain > 0 ? 'good' : ''}>{afterPlaced}/{plan.kpi.unitsOffered}</strong>
        </div>

        <div className="roi-row">
          <span title="Predicted from declared weights. The gate weighbridge is the legal check.">Axle limits (predicted)</span>
          <span className={beforeAxleOk ? 'muted' : 'bad'}>
            {beforeAxleOk ? 'Within' : 'Overload'}
          </span>
          <strong className={afterAxleOk ? 'good' : 'bad'}>
            {afterAxleOk ? 'Within ✓' : 'Overload ✕'}
          </strong>
        </div>

        {beforeFront && afterFront && (
          <div className="roi-row">
            <span>Front Axle</span>
            <span className={!beforeFront.compliant || beforeFront.utilPct > afterFront.utilPct + 3 ? 'bad' : 'muted'}>
              {Math.round(beforeFront.loadKg).toLocaleString('en-IN')} kg ({beforeFront.utilPct.toFixed(0)}%)
            </span>
            <strong className={afterFront.compliant ? 'good' : 'bad'}>
              {Math.round(afterFront.loadKg).toLocaleString('en-IN')} kg ({afterFront.utilPct.toFixed(0)}%)
            </strong>
          </div>
        )}

        {beforeRear && afterRear && (
          <div className="roi-row">
            <span>Rear Axle</span>
            <span className={!beforeRear.compliant || beforeRear.utilPct > afterRear.utilPct + 3 ? 'bad' : 'muted'}>
              {Math.round(beforeRear.loadKg).toLocaleString('en-IN')} kg ({beforeRear.utilPct.toFixed(0)}%)
            </span>
            <strong className={afterRear.compliant ? 'good' : 'bad'}>
              {Math.round(afterRear.loadKg).toLocaleString('en-IN')} kg ({afterRear.utilPct.toFixed(0)}%)
            </strong>
          </div>
        )}

        <div className="roi-row">
          <span>Truck Angle</span>
          <span className={beforeTilt.isTilted ? 'bad' : 'muted'}>
            {beforeTilt.pitchLabel}
          </span>
          <strong className={afterTilt.isTilted ? 'bad' : 'good'}>
            {afterTilt.pitchLabel}
          </strong>
        </div>
      </div>

      {/* What the Algorithm Did */}
      <div className="roi-section">
        <span className="roi-subhead">What the Algorithm Did</span>
        <ul className="roi-list">
          {assists.slice(0, 4).map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      </div>

      {/* Trip Economics */}
      {plan.economics && (
        <div className="roi-econ">
          <div>
            <span>Est. Trip Cost</span>
            <strong>{inr(plan.economics.tripCostInr)}</strong>
          </div>
          <div>
            <span>Cost / m³ Loaded</span>
            <strong>{inr(plan.marginal?.costPerM3Inr || 0)}</strong>
          </div>
        </div>
      )}

      {/* Smart Truck Switch */}
      {bestTruckTip && (
        <div className="roi-tip">
          <p>💡 {bestTruckTip.text}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            onClick={() => onPickVehicle(bestTruckTip.vehicleId)}
          >
            Switch to Recommended Truck
          </button>
        </div>
      )}
    </div>
  )
}
