// ============================================================================
// JBM LoadIQ — PLANT SERVER
// ----------------------------------------------------------------------------
// One small process per plant: stores released load plans, the append-only
// dock scan log, and trip close-outs; serves the built web app to planner PCs
// and dock tablets on the plant LAN. Node built-ins only (http + sqlite).
//
//   LOADIQ_TOKEN   shared plant token, required on every /api call except
//                  /api/health. Generated and printed if not set.
//   LOADIQ_DB      sqlite file (default ./data/loadiq.db)
//   PORT           default 8787
//   LOADIQ_DEMO    1 = showcase mode: /api/health advertises demo data and
//                  the demo token. Only ever point this at a demo database.
//
// shortcut: one shared token per plant, user name is self-declared (X-User);
// replace with JBM AD / Entra ID SSO before rollout beyond the pilot dock.
// ============================================================================
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deriveState } from '../src/engine/dockScan.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const DB_PATH = process.env.LOADIQ_DB || join(HERE, '..', 'data', 'loadiq.db')
const DIST = resolve(HERE, '..', 'dist')
const DEMO = process.env.LOADIQ_DEMO === '1'
const TOKEN = process.env.LOADIQ_TOKEN || (DEMO ? 'demo' : randomBytes(12).toString('hex'))
const MAX_BODY = 1_000_000

mkdirSync(dirname(DB_PATH), { recursive: true })
export const db = new DatabaseSync(DB_PATH)
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, created_by TEXT NOT NULL,
    status TEXT NOT NULL, truck_reg TEXT, lane TEXT, vehicle_name TEXT,
    snapshot TEXT NOT NULL, closed_at TEXT, closed_by TEXT, summary TEXT
  );
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id),
    type TEXT NOT NULL, hu_id TEXT, asset_id TEXT, code TEXT, kind TEXT,
    method TEXT, reason TEXT, at TEXT NOT NULL, by TEXT, received_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_plan ON events(plan_id, at);
  CREATE INDEX IF NOT EXISTS events_asset ON events(asset_id);
  CREATE TABLE IF NOT EXISTS patterns (
    ship_to TEXT PRIMARY KEY, name TEXT NOT NULL, vehicle_id TEXT NOT NULL, lane TEXT,
    updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
  );
`)
// Added after the first pilot build; ignore if the column already exists.
try { db.exec('ALTER TABLE events ADD COLUMN station TEXT') } catch { /* already migrated */ }

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null)
const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null)

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function authorised(req) {
  const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))
  const want = Buffer.from(TOKEN)
  return given.length === want.length && timingSafeEqual(given, want)
}

async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > MAX_BODY) throw new HttpError(413, 'Body too large')
    chunks.push(c)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw new HttpError(400, 'Invalid JSON') }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

const rowToPlan = r => r && ({
  id: r.id, createdAt: r.created_at, createdBy: r.created_by, status: r.status,
  truckReg: r.truck_reg, lane: r.lane, vehicleName: r.vehicle_name,
  closedAt: r.closed_at, closedBy: r.closed_by,
  summary: r.summary ? JSON.parse(r.summary) : null,
  ...JSON.parse(r.snapshot),
})

const eventsFor = planId => db.prepare('SELECT * FROM events WHERE plan_id = ? ORDER BY at, received_at').all(planId)
  .map(e => ({ id: e.id, type: e.type, huId: e.hu_id, assetId: e.asset_id, code: e.code, kind: e.kind, method: e.method, reason: e.reason, at: e.at, by: e.by, station: e.station }))

// ---------------------------------------------------------------------------
// validation at the trust boundary
// ---------------------------------------------------------------------------
function validateSnapshot(b) {
  if (!Array.isArray(b.units) || b.units.length === 0 || b.units.length > 2000) throw new HttpError(400, 'units must be a non-empty array (≤2000)')
  const units = b.units.map((u, i) => {
    const huId = str(u.huId, 80)
    if (!huId) throw new HttpError(400, `units[${i}].huId required`)
    return {
      huId, seq: num(u.seq) ?? i + 1, bay: num(u.bay) ?? 0, label: str(u.label, 40) || huId,
      assetType: str(u.assetType, 40), partNo: str(u.partNo, 60), partName: str(u.partName, 120),
      address: str(u.address, 60), forkliftSide: str(u.forkliftSide, 30), grossKg: num(u.grossKg), sapRef: str(u.sapRef, 30),
      stackId: str(u.stackId, 60), stackLabel: str(u.stackLabel, 40),
    }
  })
  if (new Set(units.map(u => u.huId)).size !== units.length) throw new HttpError(400, 'duplicate huId in units')
  const k = b.kpi || {}
  return {
    vehicleId: str(b.vehicleId, 60), units,
    kpi: {
      cubePct: num(k.cubePct), baselineCubePct: num(k.baselineCubePct), unitsOffered: num(k.unitsOffered),
      unitsPlaced: num(k.unitsPlaced), baselineUnitsPlaced: num(k.baselineUnitsPlaced),
      predictedGvwKg: num(k.predictedGvwKg), cargoKg: num(k.cargoKg), axleCompliant: k.axleCompliant === true,
    },
    deliveries: Array.isArray(b.deliveries) ? b.deliveries.map(d => str(d, 30)).filter(Boolean).slice(0, 50) : [],
  }
}

const EVENT_TYPES = new Set(['load', 'unload', 'reject', 'truck'])
const REG_RE = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/
const STATIONS = new Set(['dock', 'staging'])

export function summarise(plan, events, close) {
  const state = deriveState(events)
  const loaded = Object.values(state.loaded)
  const by = m => loaded.filter(e => e.method === m).length
  const rejects = events.filter(e => e.type === 'reject')
  const rejectBy = k => rejects.filter(e => e.kind === k).length
  const firstLoad = events.find(e => e.type === 'load')
  const truckAt = [...events].reverse().find(e => e.type === 'truck')?.at
  const predicted = plan.kpi?.predictedGvwKg
  const wb = num(close.weighbridgeKg)
  return {
    unitsPlanned: plan.units.length,
    unitsLoaded: loaded.length,
    unitsLeftBehind: plan.units.length - loaded.length,
    scannedLabel: by('label'),
    scannedAsset: by('asset'),
    scannedStack: by('stack'),
    stagedUnits: loaded.filter(e => e.station === 'staging').length,
    overrides: by('override'),
    wrongUnitsStopped: rejectBy('wrong-type') + rejectBy('type-complete') + rejectBy('duplicate-asset'),
    rejects: rejects.length,
    cubePct: plan.kpi?.cubePct ?? null,
    baselineCubePct: plan.kpi?.baselineCubePct ?? null,
    predictedGvwKg: predicted ?? null,
    weighbridgeKg: wb,
    gvwErrorPct: wb && predicted ? ((predicted - wb) / wb) * 100 : null,
    // Tablet clocks can be skewed; a negative duration is unusable, not zero.
    loadingMinutes: firstLoad && Date.parse(close.at) >= Date.parse(firstLoad.at)
      ? (Date.parse(close.at) - Date.parse(firstLoad.at)) / 60000 : null,
    // Truck assigned at the dock → closed: the time the single J2 dock is occupied.
    dockMinutes: truckAt && Date.parse(close.at) >= Date.parse(truckAt) ? (Date.parse(close.at) - Date.parse(truckAt)) / 60000 : null,
    notes: str(close.notes, 500),
  }
}

function metrics() {
  const trips = db.prepare("SELECT * FROM plans WHERE status = 'closed' ORDER BY closed_at DESC LIMIT 500").all().map(rowToPlan)
  const avg = (key, list = trips) => {
    const v = list.map(t => t.summary?.[key]).filter(x => Number.isFinite(x))
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
  }
  const sum = key => trips.reduce((s, t) => s + (t.summary?.[key] || 0), 0)
  const loaded = sum('unitsLoaded')
  const absErr = trips.map(t => t.summary?.gvwErrorPct).filter(Number.isFinite).map(Math.abs)
  // Weekly trend (Monday-start weeks), oldest first: is the dock getting better?
  const weeks = new Map()
  trips.forEach(t => {
    const d = new Date(t.closedAt)
    d.setUTCHours(0, 0, 0, 0)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    const k = d.toISOString().slice(0, 10)
    weeks.set(k, [...(weeks.get(k) || []), t])
  })
  const weekly = [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekOf, list]) => {
    const s = key => list.reduce((x, t) => x + (t.summary?.[key] || 0), 0)
    const units = s('unitsLoaded')
    return {
      weekOf,
      trips: list.length,
      avgCubePct: avg('cubePct', list),
      overridePct: units ? (s('overrides') / units) * 100 : null,
      stagedPct: units ? (s('stagedUnits') / units) * 100 : null,
      wrongUnitsStopped: s('wrongUnitsStopped'),
      avgLoadingMinutes: avg('loadingMinutes', list),
      avgDockMinutes: avg('dockMinutes', list),
    }
  })
  return {
    trips: trips.length,
    openPlans: db.prepare("SELECT COUNT(*) AS n FROM plans WHERE status = 'released'").get().n,
    avgCubePct: avg('cubePct'),
    avgBaselineCubePct: avg('baselineCubePct'),
    unitsLoaded: loaded,
    scanCompliancePct: loaded ? ((sum('scannedLabel') + sum('scannedAsset') + sum('scannedStack')) / loaded) * 100 : null,
    stagedPct: loaded ? (sum('stagedUnits') / loaded) * 100 : null,
    overrides: sum('overrides'),
    wrongUnitsStopped: sum('wrongUnitsStopped'),
    unitsLeftBehind: sum('unitsLeftBehind'),
    avgLoadingMinutes: avg('loadingMinutes'),
    avgDockMinutes: avg('dockMinutes'),
    weighbridgeSamples: absErr.length,
    meanAbsGvwErrorPct: absErr.length ? absErr.reduce((s, x) => s + x, 0) / absErr.length : null,
    weekly,
    recent: trips.slice(0, 50).map(t => ({
      id: t.id, truckReg: t.truckReg, lane: t.lane, vehicleName: t.vehicleName, closedAt: t.closedAt, summary: t.summary,
    })),
  }
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean) // ['api', ...]
  if (parts[1] === 'health') return send(res, 200, DEMO ? { ok: true, demo: true, demoToken: TOKEN } : { ok: true })
  if (!authorised(req)) throw new HttpError(401, 'Missing or wrong plant token')
  const user = str(req.headers['x-user'], 60) || 'unknown'
  const now = new Date().toISOString()

  if (parts[1] === 'metrics' && req.method === 'GET') return send(res, 200, metrics())

  // Standard load patterns: one per ship-to, so repeat customers release in one click.
  if (parts[1] === 'patterns' && !parts[2] && req.method === 'GET') {
    return send(res, 200, db.prepare('SELECT * FROM patterns ORDER BY name').all()
      .map(r => ({ shipTo: r.ship_to, name: r.name, vehicleId: r.vehicle_id, lane: r.lane, updatedAt: r.updated_at, updatedBy: r.updated_by })))
  }
  if (parts[1] === 'patterns' && !parts[2] && req.method === 'POST') {
    const b = await readJson(req)
    const shipTo = str(b.shipTo, 40)?.trim().toUpperCase()
    const vehicleId = str(b.vehicleId, 60)
    if (!shipTo || !vehicleId) throw new HttpError(400, 'shipTo and vehicleId required')
    db.prepare(`INSERT INTO patterns (ship_to, name, vehicle_id, lane, updated_at, updated_by) VALUES (?,?,?,?,?,?)
      ON CONFLICT(ship_to) DO UPDATE SET name = excluded.name, vehicle_id = excluded.vehicle_id, lane = excluded.lane,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(shipTo, str(b.name, 80) || shipTo, vehicleId, str(b.lane, 80), now, user)
    return send(res, 200, { shipTo })
  }
  if (parts[1] === 'patterns' && parts[2] && req.method === 'DELETE') {
    db.prepare('DELETE FROM patterns WHERE ship_to = ?').run(decodeURIComponent(parts[2]).toUpperCase())
    return send(res, 200, { ok: true })
  }

  if (parts[1] !== 'plans') throw new HttpError(404, 'Not found')
  const id = parts[2]

  if (!id && req.method === 'GET') {
    const status = str(url.searchParams.get('status'), 20)
    const rows = status
      ? db.prepare('SELECT * FROM plans WHERE status = ? ORDER BY created_at DESC LIMIT 200').all(status)
      : db.prepare('SELECT * FROM plans ORDER BY created_at DESC LIMIT 200').all()
    return send(res, 200, rows.map(rowToPlan))
  }

  if (!id && req.method === 'POST') {
    const b = await readJson(req)
    const snapshot = validateSnapshot(b)
    // Optional: market trucks are often only known when they reach the dock.
    const truckReg = str(b.truckReg, 20)?.toUpperCase().replace(/[\s-]/g, '') || null
    if (truckReg && !REG_RE.test(truckReg)) throw new HttpError(400, 'truckReg is not a valid registration')
    const planId = `LP-${now.slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`
    db.prepare('INSERT INTO plans (id, created_at, created_by, status, truck_reg, lane, vehicle_name, snapshot) VALUES (?,?,?,?,?,?,?,?)')
      .run(planId, now, user, 'released', truckReg, str(b.lane, 80), str(b.vehicleName, 80), JSON.stringify(snapshot))
    return send(res, 201, { id: planId })
  }

  const row = id && db.prepare('SELECT * FROM plans WHERE id = ?').get(id)
  if (!row) throw new HttpError(404, 'Plan not found')
  const plan = rowToPlan(row)

  if (!parts[3] && req.method === 'GET') return send(res, 200, { ...plan, events: eventsFor(id) })

  if (parts[3] === 'events' && req.method === 'POST') {
    const b = await readJson(req)
    const list = Array.isArray(b.events) ? b.events.slice(0, 500) : []
    const ins = db.prepare('INSERT OR IGNORE INTO events (id, plan_id, type, hu_id, asset_id, code, kind, method, reason, at, by, received_at, station) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    const setTruck = db.prepare("UPDATE plans SET truck_reg = ? WHERE id = ? AND status = 'released'")
    const huIds = new Set(plan.units.map(u => u.huId))
    let accepted = 0
    for (const e of list) {
      const eid = str(e.id, 64)
      if (!eid || !EVENT_TYPES.has(e.type)) continue
      if ((e.type === 'load' || e.type === 'unload') && !huIds.has(e.huId)) continue
      const reg = e.type === 'truck' ? str(e.code, 20)?.toUpperCase().replace(/[\s-]/g, '') : null
      if (e.type === 'truck' && !REG_RE.test(reg || '')) continue
      const at = Number.isFinite(Date.parse(e.at)) ? new Date(e.at).toISOString() : now
      // Events are append-only; INSERT OR IGNORE makes offline re-sends idempotent.
      const station = STATIONS.has(e.station) ? e.station : null
      const r = ins.run(eid, id, e.type, str(e.huId, 80), str(e.assetId, 60), reg || str(e.code, 80), str(e.kind, 30), str(e.method, 20), str(e.reason, 200), at, str(e.by, 60) || user, now, station)
      if (r.changes && reg) setTruck.run(reg, id)
      accepted += Number(r.changes)
    }
    return send(res, 200, { accepted })
  }

  if (parts[3] === 'close' && req.method === 'POST') {
    if (plan.status !== 'released') throw new HttpError(409, `Plan is already ${plan.status}`)
    if (!plan.truckReg) throw new HttpError(409, 'Assign the truck registration before closing')
    const b = await readJson(req)
    const summary = summarise(plan, eventsFor(id), { ...b, at: now })
    db.prepare("UPDATE plans SET status = 'closed', closed_at = ?, closed_by = ?, summary = ? WHERE id = ? AND status = 'released'")
      .run(now, user, JSON.stringify(summary), id)
    return send(res, 200, { id, summary })
  }

  if (parts[3] === 'cancel' && req.method === 'POST') {
    if (plan.status !== 'released') throw new HttpError(409, `Plan is already ${plan.status}`)
    db.prepare("UPDATE plans SET status = 'cancelled', closed_at = ?, closed_by = ? WHERE id = ?").run(now, user, id)
    return send(res, 200, { id, status: 'cancelled' })
  }

  throw new HttpError(404, 'Not found')
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.png': 'image/png', '.json': 'application/json' }

function serveStatic(res, pathname) {
  if (!existsSync(DIST)) { res.writeHead(404); return res.end('Run `npm run build` first, or use `npm run dev` for development.') }
  let file = resolve(DIST, `.${decodeURIComponent(pathname)}`)
  if (!file.startsWith(DIST + sep) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' })
  res.end(readFileSync(file))
}

// Imported by the demo seeder for its schema and summary logic; only listen when run directly.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isMain) http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url)
    else if (req.method === 'GET') serveStatic(res, url.pathname)
    else throw new HttpError(405, 'Method not allowed')
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err)
    send(res, err.status || 500, { error: err.status ? err.message : 'Internal error' })
  }
}).listen(PORT, () => {
  console.log(`LoadIQ plant server on http://0.0.0.0:${PORT}  db=${DB_PATH}`)
  if (DEMO) console.log('DEMO MODE: showcase data, token "demo". Never use with a pilot database.')
  else if (!process.env.LOADIQ_TOKEN) console.log(`LOADIQ_TOKEN not set; generated for this run: ${TOKEN}`)
})
