// ============================================================================
// JBM LoadIQ — SHOWCASE DATA SEEDER
// ----------------------------------------------------------------------------
// Builds a separate demo database that looks like three weeks of a J2 pilot:
// every truck is a real engine solve of the demo SAP file (quantities varied
// per trip), every scan goes through the real dock rules, and every close-out
// uses the real server summary. Only the human behaviour is simulated:
// override rate, staging adoption, wrong units presented, weighbridge spread.
//
//   npm run demo:seed     → app/data/loadiq-demo.db
//   npm run demo          → seed, build, serve with LOADIQ_DEMO=1
//
// Refuses to touch any database whose path does not contain "demo".
// ============================================================================
import { rmSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP = join(HERE, '..')
const DB = process.env.LOADIQ_DB || join(APP, 'data', 'loadiq-demo.db')
if (!/demo/i.test(DB)) throw new Error(`Refusing to seed ${DB}: demo data only goes into a *demo* database.`)
for (const ext of ['', '-wal', '-shm']) rmSync(DB + ext, { force: true })
process.env.LOADIQ_DB = DB

const { db, summarise } = await import('./index.mjs')
const vite = await createServer({ root: APP, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const L = p => vite.ssrLoadModule(p)
const { parseSapDeliveries } = await L('/src/data/sapImport.js')
const { buildCustomUnit } = await L('/src/components/loadplanner/LoadBuilderPanel.jsx')
const { buildDockSnapshot } = await L('/src/components/loadplanner/ReleasePanel.jsx')
const { solveLoadPlan } = await L('/src/engine/loadPlan.js')
const { deriveState, evaluateScan } = await L('/src/engine/dockScan.js')
const sd = await L('/src/data/seedData.js')
const { DEFAULT_TROLLEY_MASTER, BIN_PRESETS } = await L('/src/data/unitMasters.js')

// ---------------------------------------------------------------------------
// deterministic randomness, so every showcase run tells the same story
// ---------------------------------------------------------------------------
let seed = 20261205
const rand = () => {
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a, b) => a + (b - a) * rand()
const pick = list => list[Math.floor(rand() * list.length)]
const gauss = (mu, sd0) => mu + sd0 * Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand())
const poisson = lambda => { let k = 0, p = Math.exp(-lambda), s = p; const u = rand(); while (u > s) { k += 1; p *= lambda / k; s += p } return k }
const hex = n => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('').toUpperCase()

// ---------------------------------------------------------------------------
// plant set-up
// ---------------------------------------------------------------------------
const masters = [...DEFAULT_TROLLEY_MASTER.map(m => ({ ...m, mode: 'trolley' })), ...BIN_PRESETS.map(m => ({ ...m, mode: 'bins' }))]
const knownTypes = masters.map(m => m.id)
const shift = parseSapDeliveries(readFileSync(join(APP, 'public', 'demo', 'sap_deliveries_J2_shiftA.csv'), 'utf8'), masters)

// Lanes in the pilot, with their dispatch slots (IST hours).
const LANES = {
  'TML-SND': { vehicleId: 'BHARATBENZ-32FT', lane: 'J2 → Tata Sanand (FTL)', slots: [8.5, 20.5], regs: ['GJ01', 'GJ18', 'GJ27', 'HR55'] },
  'TML-PUNE': { vehicleId: 'BHARATBENZ-32FT', lane: 'J2 → Tata Pune (FTL)', slots: [10, 22], regs: ['MH12', 'MH14', 'MH46', 'HR55'] },
  'HCIL-TPK': { vehicleId: 'TATA-ULTRA-24', lane: 'J2 → Honda Tapukara', slots: [7, 15], regs: ['RJ14', 'HR38', 'HR55'] },
  'MSIL-MNSR': { vehicleId: 'BHARATBENZ-32FT', lane: 'J2 → Maruti Manesar (milk-run)', slots: [6.5, 14.5], regs: ['HR55', 'HR38', 'HR26'] },
  'JBM-J1-FBD': { vehicleId: 'EICHER-PRO-3019', lane: 'J2 → J1 / J3 inter-plant', slots: [11], regs: ['HR51', 'HR38'] },
}
const PLANNER = 'Planner (Shift A)'
const CHECKERS = { day: 'Checker 1 (Shift A)', night: 'Checker 2 (Shift B)' }
const OVERRIDE_REASONS = ['Label / tag damaged', 'Tag missing on asset', 'Scanner fault', 'Supervisor instruction']
const reg = prefixes => `${pick(prefixes)}${pick(['A', 'B', 'C', 'D', 'G', 'K', 'S', 'T', 'V'])}${pick(['A', 'B', 'C', 'D', 'E', 'G', 'K', 'L', 'M', 'R'])}${String(1000 + Math.floor(rand() * 9000))}`

// Pilot learning curve, week by week: fewer overrides, more staging, faster loading.
const WEEK = [
  { override: 0.06, staging: 0.55, stops: 0.5, pace: 1.1 },
  { override: 0.035, staging: 0.78, stops: 0.35, pace: 1.0 },
  { override: 0.015, staging: 0.9, stops: 0.3, pace: 0.93 },
]

const SOLVE = { enforceLifo: false, allowStacking: true, allowRotation: true, allowVoidRecovery: true, uncertainty: false }
let deliveryNo = 8045100000

function solveTrip(shipTo, cfg, scale) {
  const entries = shift.entries.filter(e => e.shipTo === shipTo).map(e => {
    deliveryNo += 1
    return { ...e, id: `${e.id}-${deliveryNo}`, qty: Math.max(1, Math.round(e.qty * scale)), sapRef: String(deliveryNo) }
  })
  const built = entries.map(buildCustomUnit)
  const helpers = { getPart: id => built.find(u => u.part.id === id)?.part || sd.getPart(id), getCustomer: sd.getCustomer }
  const vt = sd.getVehicleType(cfg.vehicleId)
  const plan = solveLoadPlan(vt, built.map(u => u.order), helpers, SOLVE)
  return { plan, vt }
}

// ---------------------------------------------------------------------------
// one truck at the dock: scans through the real rules
// ---------------------------------------------------------------------------
function simulateDock(snap, { startMs, week, stagedShare, leaveBehind, checker, truckReg }) {
  const events = []
  const used = new Set()
  let t = startMs
  let n = 0
  const at = () => new Date(t).toISOString()
  const add = e => events.push({ id: `demo-${hex(10)}-${(n += 1)}`, at: at(), by: checker, ...e })
  const serial = type => {
    let s
    do { s = `${type}-${String(1 + Math.floor(rand() * 400)).padStart(4, '0')}` } while (used.has(s))
    used.add(s)
    return s
  }

  // What the checker scans: one per stack, the asset tag for tagged packaging, else the plan label.
  const seenStacks = new Set()
  let items = []
  snap.units.forEach(u => {
    if (u.stackLabel) {
      if (!seenStacks.has(u.stackLabel)) { seenStacks.add(u.stackLabel); items.push({ code: u.stackLabel, units: snap.units.filter(x => x.stackLabel === u.stackLabel) }) }
    } else if (u.assetType) items.push({ asset: u.assetType, units: [u] })
    else items.push({ code: u.label, units: [u] })
  })
  if (leaveBehind) items = items.slice(0, -leaveBehind)

  const stagedCount = Math.round(items.length * stagedShare)
  const staged = items.slice(0, stagedCount).sort(() => rand() - 0.5) // any order at staging
  const dock = items.slice(stagedCount)
  const stopsAt = new Set(Array.from({ length: poisson(WEEK[week].stops) }, () => Math.floor(rand() * Math.max(items.length, 1))))
  const presentTypes = new Set(snap.units.map(u => u.assetType).filter(Boolean))
  const foreign = knownTypes.filter(k => !presentTypes.has(k))

  const scan = (code, station) => {
    const r = evaluateScan(snap, deriveState(events), code, knownTypes, { station })
    if (r.ok) r.huIds.forEach(huId => add({ type: 'load', huId, assetId: r.assetId, code, method: r.method, kind: r.kind, station }))
    else add({ type: 'reject', code, kind: r.kind, huId: r.huId, station })
  }

  // Staging: the checker walks the lane while the previous truck is still on the dock.
  // Dock: the forklift moves every unit; units not staged are also checked there, which is slower.
  const sequence = [...staged.map(i => [i, 'staging']), ...dock.map(i => [i, 'dock'])]
  let truckArrived = false
  const arrive = () => {
    if (truckArrived) return
    truckArrived = true
    t += 60e3 * between(4, 18) // previous truck clears the dock
    if (truckReg) add({ type: 'truck', code: truckReg, kind: 'assign' })
  }
  sequence.forEach(([item, station], idx) => {
    if (station === 'dock') arrive()
    t += 1000 * (station === 'staging' ? between(15, 32) : between(120, 170) * WEEK[week].pace)
    if (stopsAt.has(idx)) {
      // A wrong unit presented: a foreign trolley type, or a re-scanned tag.
      const lastAsset = [...events].reverse().find(e => e.assetId)?.assetId
      const code = lastAsset && rand() < 0.35 ? lastAsset : `${pick(foreign.length ? foreign : knownTypes)}-${String(1 + Math.floor(rand() * 400)).padStart(4, '0')}`
      scan(code, station)
      t += 1000 * between(20, 60)
    }
    if (rand() < 0.08) { scan(`JBM-${hex(3)}`, station); t += 4000 } // misread
    if (rand() < WEEK[week].override) {
      item.units.forEach(u => add({ type: 'load', huId: u.huId, method: 'override', kind: 'override', reason: pick(OVERRIDE_REASONS), station }))
      return
    }
    scan(item.code || serial(item.asset), station)
  })
  arrive()
  // Forklift time for units already checked at staging.
  staged.forEach(() => { t += 1000 * between(90, 130) * WEEK[week].pace })
  t += 1000 * 60 * between(3, 8) // paperwork and gate pass
  return { events, closeMs: t }
}

// ---------------------------------------------------------------------------
// write
// ---------------------------------------------------------------------------
const insPlan = db.prepare(`INSERT INTO plans (id, created_at, created_by, status, truck_reg, lane, vehicle_name, snapshot, closed_at, closed_by, summary)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
const insEvent = db.prepare(`INSERT INTO events (id, plan_id, type, hu_id, asset_id, code, kind, method, reason, at, by, received_at, station)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
const insPattern = db.prepare('INSERT INTO patterns (ship_to, name, vehicle_id, lane, updated_at, updated_by) VALUES (?,?,?,?,?,?)')

const IST_MS = 5.5 * 3600e3
const istDayStart = ms => { const d = new Date(ms + IST_MS); d.setUTCHours(0, 0, 0, 0); return d.getTime() - IST_MS }
const today = istDayStart(Date.now())
const DAYS = 21

function savePlan({ snap, vt, cfg, createdMs, status, truckReg, events, closeMs, summary }) {
  const id = `LP-${new Date(createdMs + IST_MS).toISOString().slice(0, 10).replace(/-/g, '')}-${hex(6)}`
  const snapshot = { vehicleId: vt.id, units: snap.units, kpi: snap.kpi, deliveries: snap.deliveries }
  insPlan.run(id, new Date(createdMs).toISOString(), PLANNER, status, truckReg, cfg.lane, vt.name, JSON.stringify(snapshot),
    closeMs ? new Date(closeMs).toISOString() : null, closeMs ? events.at(-1)?.by || PLANNER : null, summary ? JSON.stringify(summary) : null)
  events.forEach(e => insEvent.run(e.id, id, e.type, e.huId || null, e.assetId || null, e.code || null, e.kind || null, e.method || null,
    e.reason || null, e.at, e.by, e.at, e.station || null))
  return id
}

db.exec('BEGIN')
const pilotStart = today - (DAYS - 1) * 86400e3
for (const [shipTo, cfg] of Object.entries(LANES)) {
  insPattern.run(shipTo, shipTo, cfg.vehicleId, cfg.lane, new Date(pilotStart - 86400e3).toISOString(), PLANNER)
}

let closed = 0
for (let d = DAYS - 1; d >= 1; d -= 1) {
  const day = today - d * 86400e3
  if (new Date(day + IST_MS).getUTCDay() === 0) continue // Sunday off
  const week = Math.min(2, Math.floor((DAYS - 1 - d) / 7))
  for (const [shipTo, cfg] of Object.entries(LANES)) {
    for (const slot of cfg.slots) {
      const { plan, vt } = solveTrip(shipTo, cfg, between(0.75, 1))
      if (!plan || plan.empty || !plan.distribution.axleCompliant) continue
      const snap = buildDockSnapshot(plan, vt, '', cfg.lane)
      const departMs = day + slot * 3600e3
      const startMs = departMs - 3600e3 * between(1.4, 1.8)
      const truckReg = reg(cfg.regs)
      const leaveBehind = rand() < 0.03 ? 1 + Math.floor(rand() * 2) : 0
      const { events, closeMs } = simulateDock(snap, {
        startMs, week, leaveBehind,
        stagedShare: Math.min(1, Math.max(0, gauss(WEEK[week].staging, 0.12))),
        checker: slot >= 14 ? CHECKERS.night : CHECKERS.day,
        truckReg,
      })
      const weighbridgeKg = rand() < 0.85 ? Math.round(snap.kpi.predictedGvwKg * (1 + gauss(0.007, 0.011)) / 10) * 10 : null
      const left = snap.units.length - Object.keys(deriveState(events).loaded).length
      const notes = left ? `QA hold: ${left} unit(s) held back for rework (Critical PDI)` : null
      const summary = summarise({ ...snap, units: snap.units }, events, { at: new Date(closeMs).toISOString(), weighbridgeKg, notes })
      savePlan({ snap, vt, cfg, createdMs: startMs - 3600e3 * between(1, 2.5), status: 'closed', truckReg, events, closeMs, summary })
      closed += 1
    }
  }
}

// Today's open trucks for the live dock demo.
const now = Date.now()
const live = [
  { shipTo: 'TML-SND', truck: true, stagedShare: 0.4 },
  { shipTo: 'HCIL-TPK', truck: true, stagedShare: 0 },
  { shipTo: 'MSIL-MNSR', truck: false, stagedShare: 0 },
]
for (const l of live) {
  const cfg = LANES[l.shipTo]
  const { plan, vt } = solveTrip(l.shipTo, cfg, 1)
  const snap = buildDockSnapshot(plan, vt, '', cfg.lane)
  const truckReg = l.truck ? reg(cfg.regs) : null
  let events = []
  if (l.stagedShare > 0) {
    const sim = simulateDock(snap, { startMs: now - 25 * 60e3, week: 2, stagedShare: 1, leaveBehind: 0, checker: CHECKERS.day, truckReg: null })
    const keep = Math.round(Object.keys(deriveState(sim.events).loaded).length * l.stagedShare)
    // Stop the simulated checker part-way: keep events up to the keep-th unit loaded.
    let loaded = 0
    const cut = sim.events.findIndex(e => e.type === 'load' && (loaded += 1) === keep)
    events = sim.events.slice(0, cut + 1).filter(e => Date.parse(e.at) < now)
  }
  if (truckReg) events.unshift({ id: `demo-${hex(10)}-truck`, type: 'truck', code: truckReg, kind: 'assign', at: new Date(now - 30 * 60e3).toISOString(), by: CHECKERS.day })
  savePlan({ snap, vt, cfg, createdMs: now - 2 * 3600e3, status: 'released', truckReg, events })
}
db.exec('COMMIT')

console.log(`Demo database ready: ${DB}`)
console.log(`  ${closed} closed trucks over ${DAYS} days, ${live.length} open at the dock, ${Object.keys(LANES).length} standard patterns`)
await vite.close()
