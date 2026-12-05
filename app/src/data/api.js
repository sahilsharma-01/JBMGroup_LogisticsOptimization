// Client for the LoadIQ plant server, plus an offline outbox so dock tablets
// keep scanning when the Wi-Fi drops. Events carry their own ids, and the
// server ignores duplicates, so re-sending is always safe.

const CONN_KEY = 'jbm.loadiq.conn.v1'
const OUTBOX_KEY = 'jbm.loadiq.outbox.v1'
const PLAN_CACHE_KEY = 'jbm.loadiq.planCache.v1'

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}

export const getConn = () => read(CONN_KEY, { token: '', user: '' })
export const setConn = conn => write(CONN_KEY, conn)

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function call(path, { method = 'GET', body } = {}) {
  const { token, user } = getConn()
  let res
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-User': user || 'unknown' },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Plant server unreachable')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error || `HTTP ${res.status}`)
  return data
}

let serverInfoPromise = null
/** Cached /api/health, e.g. { ok, demo, demoToken } when the server runs in showcase mode. */
export const serverInfo = () => (serverInfoPromise ||= call('/health').catch(() => { serverInfoPromise = null; return {} }))

export const api = {
  health: () => call('/health'),
  listPlans: status => call(`/plans${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  getPlan: id => call(`/plans/${encodeURIComponent(id)}`),
  releasePlan: body => call('/plans', { method: 'POST', body }),
  postEvents: (id, events) => call(`/plans/${encodeURIComponent(id)}/events`, { method: 'POST', body: { events } }),
  closePlan: (id, body) => call(`/plans/${encodeURIComponent(id)}/close`, { method: 'POST', body }),
  cancelPlan: id => call(`/plans/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} }),
  metrics: () => call('/metrics'),
  listPatterns: () => call('/patterns'),
  savePattern: body => call('/patterns', { method: 'POST', body }),
  deletePattern: shipTo => call(`/patterns/${encodeURIComponent(shipTo)}`, { method: 'DELETE' }),
}

// ---------------------------------------------------------------------------
// offline outbox
// ---------------------------------------------------------------------------
export function queueEvents(planId, events) {
  const box = read(OUTBOX_KEY, {})
  box[planId] = [...(box[planId] || []), ...events]
  write(OUTBOX_KEY, box)
}

export const pendingEvents = planId => read(OUTBOX_KEY, {})[planId] || []

/** Sends everything queued. Returns the number of events still pending. */
export async function flushOutbox() {
  const box = read(OUTBOX_KEY, {})
  for (const [planId, events] of Object.entries(box)) {
    if (!events.length) { delete box[planId]; continue }
    try {
      await api.postEvents(planId, events)
      delete box[planId]
    } catch (err) {
      // 4xx other than auth means the plan is gone; keep auth/network failures for retry.
      if (err.status >= 400 && err.status < 500 && err.status !== 401) delete box[planId]
    }
  }
  write(OUTBOX_KEY, box)
  return Object.values(box).reduce((s, l) => s + l.length, 0)
}

export function cachePlan(plan) {
  const cache = read(PLAN_CACHE_KEY, {})
  cache[plan.id] = plan
  // Keep the 20 most recent plans so a tablet can reopen a truck offline.
  const ids = Object.keys(cache).sort((a, b) => (cache[b].createdAt || '').localeCompare(cache[a].createdAt || '')).slice(20)
  ids.forEach(id => delete cache[id])
  write(PLAN_CACHE_KEY, cache)
}

export const getCachedPlan = id => read(PLAN_CACHE_KEY, {})[id] || null
export const cachedPlans = () => Object.values(read(PLAN_CACHE_KEY, {}))

export const newEventId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)
