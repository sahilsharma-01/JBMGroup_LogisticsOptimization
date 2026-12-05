import { useMemo } from 'react'
import { getCustomer, getPart, getVehicleType } from '../data/seedData'
import { solveLoadPlan, planFleetSplit } from '../engine/loadPlan'
import { buildCustomUnit } from '../components/loadplanner/LoadBuilderPanel'
import { inr } from '../components/loadplanner/format'
import { computeRoi, DEFAULT_LANES } from '../engine/roi'

// Sample outbound consignment: the usual loading pattern needs a second truck for it,
// the optimized pattern fits it on one.
const DEMO_ENTRIES = [
  {
    id: 'EXEC-TR-1',
    mode: 'trolley',
    code: 'TR-1500',
    name: 'BIW Subframe Trolley (TR-1500)',
    lengthMm: 1500,
    widthMm: 1000,
    heightMm: 1200,
    tareKg: 72,
    cargoKg: 320,
    qty: 6,
    stackable: false,
    maxStackTiers: 1,
    topLoadCapacityKg: 0,
    rotatableYaw: true,
    packaging: 'Panel Trolley (TR-1800)',
  },
  {
    id: 'EXEC-BIN-1',
    mode: 'bins',
    code: 'KLT-4314',
    name: 'Euro KLT Stacking Bin (600×400×280)',
    lengthMm: 600,
    widthMm: 400,
    heightMm: 280,
    tareKg: 2.8,
    cargoKg: 18,
    qty: 144,
    stackable: true,
    maxStackTiers: 6,
    topLoadCapacityKg: 60,
    rotatableYaw: true,
    packaging: 'Euro KLT Stacking Bins (KLT-4314)',
  },
  {
    id: 'EXEC-LOOSE-1',
    mode: 'loose',
    code: 'LOOSE',
    name: 'Loose Stamped Assembly',
    lengthMm: 1100,
    widthMm: 800,
    heightMm: 650,
    tareKg: 0,
    cargoKg: 140,
    qty: 12,
    stackable: true,
    maxStackTiers: 4,
    topLoadCapacityKg: 1500,
    rotatableYaw: true,
    packaging: 'Steel Stillage (ST-1200)',
  },
]

const STEPS = [
  { step: '1', text: 'Enter what is going out: trolleys, bins, loose parts (or import the SAP delivery list).' },
  { step: '2', text: 'LoadIQ finds the layout with the least empty air and the smallest truck that takes it.' },
  { step: '3', text: 'Print the loading sheet. The dock loads exactly as shown.' },
]

const ROADMAP = [
  { phase: 'Now', items: 'Load Optimizer: best layout, fewest trucks, printable loading sheet' },
  { phase: 'Next', items: 'Scan-to-verify at the dock: right units on the right truck' },
  { phase: 'Later', items: 'Dock slot booking, bin/trolley tracking, SAP posting' },
]

const TRIP_COST_INR = 15000 // benchmark only; the optimizer takes the real lane rate

export default function ChairmanBrief({ onNavigate }) {
  const { plan, optTrucks, manualTrucks } = useMemo(() => {
    const built = DEMO_ENTRIES.map(buildCustomUnit)
    const helpers = {
      getPart: (id) => built.find(u => u.part.id === id)?.part || getPart(id),
      getCustomer,
    }
    const vehicleType = getVehicleType('BHARATBENZ-32FT')
    const opts = { enforceLifo: false, allowStacking: true, allowRotation: true, allowVoidRecovery: true, uncertainty: false }
    const orders = built.map(u => u.order)
    const p = solveLoadPlan(vehicleType, orders, helpers, opts)
    const split = planFleetSplit(vehicleType, orders, helpers, opts)
    const basePlaced = Math.max(1, p.baseline?.kpi.unitsPlaced || p.kpi.unitsPlaced)
    return {
      plan: p,
      optTrucks: split.tripsRequired,
      manualTrucks: Math.max(split.tripsRequired, Math.ceil(p.kpi.unitsOffered / basePlaced)),
    }
  }, [])

  const base = plan?.baseline
  const afterCube = plan?.kpi.cubeOccupancyPct || 0
  const beforeCube = base?.kpi.cubeOccupancyPct || 0
  const trucksSaved = manualTrucks - optTrucks

  const roi = computeRoi({ lanes: DEFAULT_LANES, manualFillPct: beforeCube, plannedFillPct: afterCube })

  return (
    <div className="cb-wrap">
      <section className="cb-hero">
        <div>
          <span className="cb-eyebrow">JBM GROUP · LOADIQ</span>
          <h1>Stop paying to ship empty air</h1>
          <p>Fit more on every truck, send fewer trucks, and load them safely balanced.</p>
        </div>
        <div className="cb-hero-actions">
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('loadPlanner')}>
            Open Load Optimizer →
          </button>
        </div>
      </section>

      <div className="cb-grid">
        <article className="cb-card problem">
          <div className="cb-card-tag problem">1 · THE PROBLEM</div>
          <h3>Trucks leave part-empty</h3>
          <ul className="cb-list">
            <li><strong>Paying for air:</strong> loading by habit leaves gaps between trolleys, bins and loose parts.</li>
            <li><strong>Extra trucks:</strong> what does not fit goes on another truck, at full freight.</li>
            <li><strong>Unbalanced loads:</strong> heavy units at the doors tilt the truck and risk overload fines.</li>
          </ul>
        </article>

        <article className="cb-card solution">
          <div className="cb-card-tag solution">2 · HOW IT WORKS</div>
          <h3>Three steps</h3>
          <ol className="cb-flow">
            {STEPS.map(f => (
              <li key={f.step}>
                <span className="cb-flow-step">{f.step}</span>
                <div><p>{f.text}</p></div>
              </li>
            ))}
          </ol>
        </article>

        <article className="cb-card output">
          <div className="cb-card-tag output">3 · LIVE RESULT (SAMPLE CONSIGNMENT)</div>
          <h3>Usual loading vs. LoadIQ</h3>
          <div className="cb-compare">
            <div className="cb-comp-head">
              <span>32 ft truck</span>
              <span>Usual</span>
              <span>LoadIQ</span>
            </div>
            <div className="cb-comp-row">
              <span>Units on first truck</span>
              <span className="bad">{base?.kpi.unitsPlaced}/{plan?.kpi.unitsOffered}</span>
              <strong className="good">{plan?.kpi.unitsPlaced}/{plan?.kpi.unitsOffered}</strong>
            </div>
            <div className="cb-comp-row">
              <span>Trucks needed</span>
              <span className="bad">{manualTrucks}</span>
              <strong className="good">{optTrucks}</strong>
            </div>
            <div className="cb-comp-row">
              <span>Space used</span>
              <span>{beforeCube.toFixed(0)}%</span>
              <strong className="good">{afterCube.toFixed(0)}%</strong>
            </div>
          </div>
          <p className="cb-footnote">
            &quot;Usual&quot; is modelled: loaded in paperwork order from the doors, no turning, no stacking into gaps.
          </p>
        </article>

        <article className="cb-card roi">
          <div className="cb-card-tag roi">4 · SAVINGS</div>
          <h3>{trucksSaved > 0 ? `${trucksSaved} truck${trucksSaved > 1 ? 's' : ''} fewer on this consignment` : 'Same trucks, less empty air'}</h3>
          <div className="cb-roi-metrics">
            <div>
              <span>This consignment</span>
              <strong>{inr(trucksSaved * TRIP_COST_INR)}</strong>
            </div>
            <div>
              <span>Per year, per-trip lanes (modelled)</span>
              <strong>{inr(roi.freightInr)}</strong>
            </div>
          </div>
          <p className="cb-footnote">
            At {inr(TRIP_COST_INR)} per trip. The yearly figure applies the {roi.tripReductionPct.toFixed(1)}% space gain to
            per-trip lanes only (Tata Sanand, Tata Pune, Honda); fixed-contract milk-runs save nothing until the contract changes.
            Lane volumes and rates are placeholders for JBM transport data.
          </p>
        </article>
      </div>

      <section className="cb-roadmap" aria-label="Roadmap">
        <h2>What comes after</h2>
        <ol className="cb-roadmap-3">
          {ROADMAP.map(r => (
            <li key={r.phase}><strong>{r.phase}</strong><span>{r.items}</span></li>
          ))}
        </ol>
      </section>
    </div>
  )
}
