import { useEffect, useMemo, useState } from 'react'
import { vehicleTypes, getCustomer, getPart, getVehicleType } from '../data/seedData'
import { withVehicleOverrides, resolveVehicle } from '../engine/specs'
import { solveLoadPlan, rankVehicles, planFleetSplit } from '../engine/loadPlan'
import LoadViewport3D from '../components/LoadViewport3D'
import LoadPatternBlueprint from '../components/LoadPatternBlueprint'
import DockSheet from '../components/loadplanner/DockSheet'
import VehicleInputPanel from '../components/loadplanner/VehicleInputPanel'
import LoadBuilderPanel, { buildCustomUnit } from '../components/loadplanner/LoadBuilderPanel'
import OptimizationReturnPanel from '../components/loadplanner/OptimizationReturnPanel'
import { getUnitBarcode } from '../data/barcode'
import SapImportPanel from '../components/loadplanner/SapImportPanel'
import { PLANNER_STORE_KEY } from '../data/plannerStore'

const VIEWS = [
  { id: '3d', label: '3D View' },
  { id: '2d', label: '2D Blueprint' },
  { id: 'sheet', label: 'Loading Sheet' },
]

const STORE_KEY = PLANNER_STORE_KEY

const DEFAULT_ENTRIES = [
  {
    id: 'LOAD-TR-DEFAULT',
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
    id: 'LOAD-BIN-DEFAULT',
    mode: 'bins',
    code: 'KLT-4314',
    name: 'Euro KLT Stacking Bin (600×400×280)',
    lengthMm: 600,
    widthMm: 400,
    heightMm: 280,
    tareKg: 2.8,
    cargoKg: 18,
    qty: 40,
    stackable: true,
    maxStackTiers: 6,
    topLoadCapacityKg: 60,
    rotatableYaw: true,
    packaging: 'Euro KLT Stacking Bins (KLT-4314)',
  },
]

function loadStored() {
  try {
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(STORE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export default function LoadPlanner() {
  const stored = useMemo(loadStored, [])

  const [vehicleId, setVehicleId] = useState(stored?.vehicleId || 'EICHER-PRO-3019')
  const [customEntries, setCustomEntries] = useState(stored?.customEntries || DEFAULT_ENTRIES)
  const [vehicleOverrides, setVehicleOverrides] = useState(stored?.vehicleOverrides || {})
  const [tripCostInr, setTripCostInr] = useState(stored?.tripCostInr ?? 15000)
  const [view, setView] = useState('3d')
  const [editTruck, setEditTruck] = useState(false)
  const [selectedHuId, setSelectedHuId] = useState(null)
  const [scannedIds, setScannedIds] = useState(() => new Set())

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        vehicleId, customEntries, vehicleOverrides, tripCostInr,
      }))
    } catch { /* ignore storage errors */ }
  }, [vehicleId, customEntries, vehicleOverrides, tripCostInr])

  const builtCustom = useMemo(() => customEntries.map(buildCustomUnit), [customEntries])

  const helpers = useMemo(() => ({
    getPart: (id) => builtCustom.find(u => u.part.id === id)?.part || getPart(id),
    getCustomer,
  }), [builtCustom])

  const orders = useMemo(() => builtCustom.map(u => u.order), [builtCustom])

  const vehicleType = useMemo(
    () => withVehicleOverrides(getVehicleType(vehicleId), vehicleOverrides),
    [vehicleId, vehicleOverrides],
  )
  const vehicle = useMemo(() => resolveVehicle(vehicleType), [vehicleType])

  const solveOpts = useMemo(() => ({
    enforceLifo: false,
    allowStacking: true,
    allowRotation: true,
    allowVoidRecovery: true,
    uncertainty: false,
  }), [])

  const plan = useMemo(
    () => solveLoadPlan(vehicleType, orders, helpers, solveOpts),
    [vehicleType, orders, helpers, solveOpts],
  )

  const toggleScan = (huId) => {
    setScannedIds(prev => {
      const next = new Set(prev)
      if (next.has(huId)) next.delete(huId)
      else next.add(huId)
      return next
    })
  }

  const scanByCode = (code) => {
    if (!plan || plan.empty) return false
    const match = plan.placements.find(p => getUnitBarcode(p) === code || p.huId.toUpperCase() === code)
    if (!match) return false
    setScannedIds(prev => {
      const next = new Set(prev)
      next.add(match.huId)
      return next
    })
    setSelectedHuId(match.huId)
    return true
  }

  // How many trucks this cargo needs, the optimized way vs. the usual way, and what that saves.
  const dispatch = useMemo(() => {
    if (!plan || plan.empty) return null
    const split = plan.kpi.unitsRejected > 0 ? planFleetSplit(vehicleType, orders, helpers, solveOpts) : null
    const optTrucks = split ? split.tripsRequired : 1
    // shortcut: usual-way truck count is scaled from how many units the manual pattern fits on one truck;
    // run a full manual split if planners dispute the number.
    const basePlaced = Math.max(1, plan.baseline?.kpi.unitsPlaced || plan.kpi.unitsPlaced)
    const manualTrucks = Math.max(optTrucks, Math.ceil(plan.kpi.unitsOffered / basePlaced))
    return {
      optTrucks,
      manualTrucks,
      complete: split ? split.complete : true,
      savedInr: (manualTrucks - optTrucks) * (Number(tripCostInr) || 0),
    }
  }, [plan, vehicleType, orders, helpers, solveOpts, tripCostInr])

  const ranking = useMemo(() => {
    if (!orders.length) return []
    return rankVehicles(
      vehicleTypes.map(v => withVehicleOverrides(v, vehicleOverrides)),
      orders,
      helpers,
      solveOpts,
    )
  }, [orders, helpers, solveOpts, vehicleOverrides])

  const empty = !plan || plan.empty
  const cubeUsedPct = empty ? 0 : plan.kpi.cubeOccupancyPct
  const airTravelPct = empty ? 100 : Math.max(0, 100 - cubeUsedPct)
  const deckVolM3 = vehicle?.deckVolumeM3 || 0
  const goodsVolM3 = empty ? 0 : plan.capacity.goodsVolumeM3
  const airVolM3 = Math.max(0, deckVolM3 - goodsVolM3)
  const cargoTonnes = empty ? 0 : plan.distribution.cargoMassKg / 1000
  const maxTonnes = (vehicleType?.payloadKg || 0) / 1000

  const axleOk = empty ? true : plan.distribution.axles.every(a => a.compliant) && plan.distribution.gvwOverloadKg <= 0
  const rejectedCount = empty ? 0 : plan.kpi.unitsRejected
  const isFitAndLegal = !empty && axleOk && rejectedCount === 0

  const statusText = empty
    ? 'Add cargo'
    : rejectedCount > 0
      ? `${rejectedCount} didn't fit`
      : !axleOk
        ? 'Predicted axle / GVW overload'
        : 'Fits · axles OK (predicted)'

  const statusTone = empty ? '' : isFitAndLegal ? 'ok' : 'bad'

  const bestTruckTip = useMemo(() => {
    if (empty || !ranking.length) return null
    const compliantFits = ranking
      .filter(r => r.feasible)
      .sort((a, b) => b.cubeOccupancyPct - a.cubeOccupancyPct)
    const best = compliantFits[0]
    if (!best || best.vehicleId === vehicleId) return null
    const bestAir = Math.max(0, 100 - best.cubeOccupancyPct)
    if (!isFitAndLegal) {
      return {
        vehicleId: best.vehicleId,
        text: `Switch to ${best.name} so all units fit legally (${best.cubeOccupancyPct.toFixed(0)}% volume used)`,
      }
    }
    if (best.cubeOccupancyPct - cubeUsedPct >= 5) {
      return {
        vehicleId: best.vehicleId,
        text: `Switch to ${best.name} to cut empty air from ${airTravelPct.toFixed(0)}% to ${bestAir.toFixed(0)}%`,
      }
    }
    return null
  }, [empty, ranking, vehicleId, isFitAndLegal, cubeUsedPct, airTravelPct])

  return (
    <div className="opt-shell opt-shell-3col">
      {/* ======== LEFT: INPUTS ======== */}
      <aside className="opt-left">
        <div className="opt-col-tag input">1 · INPUT — Truck &amp; Cargo</div>
        <div className="ste-box">
          <div><strong>Does:</strong> Collects the truck size and cargo list.</div>
          <div><strong>How:</strong> Pick a truck class, then add trolleys, bins, or loose parts.</div>
          <div><strong>Solves:</strong> Gives exact sizes and weights before loading.</div>
        </div>
        <section className="opt-step">
          <div className="opt-step-head">
            <strong>1. Truck Class</strong>
            <button
              type="button"
              className="lb-link-btn"
              onClick={() => setEditTruck(s => !s)}
            >
              {editTruck ? 'Done' : 'Edit size'}
            </button>
          </div>
          <select
            className="lb-select"
            value={vehicleId}
            onChange={e => setVehicleId(e.target.value)}
          >
            {vehicleTypes.map(v => (
              <option key={v.id} value={v.id}>
                {v.name} ({(v.maxWeight / 1000).toFixed(1)}t · {v.volumeCuM}m³)
              </option>
            ))}
          </select>
          {vehicle && (
            <div className="opt-truck-meta">
              {(vehicle.deck.lengthMm / 1000).toFixed(2)}m × {(vehicle.deck.widthMm / 1000).toFixed(2)}m × {(vehicle.deck.heightMm / 1000).toFixed(2)}m
              {' · '}Max {maxTonnes.toFixed(1)} t
            </div>
          )}
          {editTruck && (
            <div className="opt-truck-edit">
              <VehicleInputPanel
                vehicleType={vehicleType}
                vehicle={vehicle}
                overrides={vehicleOverrides}
                onChange={setVehicleOverrides}
                onReset={() => {
                  const next = { ...vehicleOverrides }
                  delete next[vehicleId]
                  setVehicleOverrides(next)
                }}
              />
            </div>
          )}
        </section>

        <section className="opt-step">
          <div className="opt-step-head">
            <strong>2. Add Cargo</strong>
          </div>
          <SapImportPanel customEntries={customEntries} onChangeCustomEntries={setCustomEntries} />
          <LoadBuilderPanel
            customEntries={customEntries}
            onChangeCustomEntries={setCustomEntries}
            plan={plan}
            onClearAll={() => setCustomEntries([])}
          />
        </section>

        <section className="opt-step">
          <div className="opt-step-head">
            <strong>3. Cost per truck trip</strong>
          </div>
          <label className="opt-cost">
            <span>₹</span>
            <input type="number" min="0" step="500" value={tripCostInr} aria-label="Cost per truck trip in rupees"
              onChange={e => setTripCostInr(e.target.value === '' ? '' : Number(e.target.value))} />
          </label>
          <small className="opt-cost-hint">What the transporter charges for one trip on this lane.</small>
        </section>
      </aside>

      {/* ======== CENTER: LIVE VIEW ======== */}
      <section className="opt-center">
        <div className="opt-summary-bar">
          <div className="opt-kpis">
            <div className="opt-col-tag algo">2 · ALGORITHM</div>
            <div className="opt-kpi">
              <span className="opt-kpi-label">Volume Used</span>
              <div className="opt-kpi-val">
                <strong>{cubeUsedPct.toFixed(0)}%</strong>
                <small>{goodsVolM3.toFixed(1)} / {deckVolM3.toFixed(1)} m³</small>
              </div>
              <div className="opt-bar"><div style={{ width: `${Math.min(cubeUsedPct, 100)}%` }} /></div>
            </div>

            <div className={`opt-kpi ${airTravelPct <= 25 ? 'ok' : airTravelPct <= 45 ? 'warn' : 'bad'}`}>
              <span className="opt-kpi-label">Air Travel (Empty)</span>
              <div className="opt-kpi-val">
                <strong>{airTravelPct.toFixed(0)}%</strong>
                <small>{airVolM3.toFixed(1)} m³ empty</small>
              </div>
            </div>

            <div className="opt-kpi">
              <span className="opt-kpi-label">Weight</span>
              <div className="opt-kpi-val">
                <strong>{cargoTonnes.toFixed(1)} t</strong>
                <small>of {maxTonnes.toFixed(1)} t max</small>
              </div>
            </div>

            <div className={`opt-status-pill ${statusTone}`}>
              {statusText}
            </div>
          </div>

          <div className="opt-view-tabs">
            {VIEWS.map(v => (
              <button
                key={v.id}
                type="button"
                className={`opt-view-btn ${view === v.id ? 'active' : ''}`}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ste-box ste-box-inline">
          <span><strong>Does:</strong> Finds the best 3D slot for each item.</span>
          <span><strong>How:</strong> Stacks safe items, turns boxes 90°, and balances axle weight.</span>
          <span><strong>Solves:</strong> Cuts empty air travel and stops unsafe truck tilt.</span>
        </div>

        <div className={`opt-stage ${view === '3d' ? 'flush' : ''}`}>
          {view === '3d' && (
            <LoadViewport3D
              plan={plan}
              selectedHuId={selectedHuId}
              onSelectUnit={setSelectedHuId}
              simple={true}
              scannedIds={scannedIds}
              onToggleScan={toggleScan}
            />
          )}
          {view === '2d' && (
            <LoadPatternBlueprint
              plan={plan}
              selectedHuId={selectedHuId}
              onSelectUnit={setSelectedHuId}
            />
          )}
          {view === 'sheet' && (
            !empty
              ? (
                <DockSheet
                  plan={plan}
                  selectedHuId={selectedHuId}
                  onSelectUnit={setSelectedHuId}
                  scannedIds={scannedIds}
                  onToggleScan={toggleScan}
                  onScanCode={scanByCode}
                />
              )
              : <div className="lp-empty">Add cargo to generate a loading sheet.</div>
          )}
        </div>
      </section>

      {/* ======== RIGHT: OPTIMIZATION & BEFORE/AFTER ROI ======== */}
      <aside className="opt-roi-col">
        <OptimizationReturnPanel
          plan={plan}
          dispatch={dispatch}
          bestTruckTip={bestTruckTip}
          onPickVehicle={setVehicleId}
        />
      </aside>
    </div>
  )
}
