// ============================================================================
// JBM LoadIQ — DOCK SCAN-TO-VERIFY RULES
// ----------------------------------------------------------------------------
// Two kinds of code reach the dock scanner:
//
//   1. PLAN LABEL   JBM-<part>-<seq> printed on the loading sheet, or the huId.
//                   Identifies one exact slot in the plan.
//      STACK LABEL  JBM-<part>-S<seq>, one label per column the packer built
//                   (e.g. 6 KLT bins high). One scan loads the whole stack.
//   2. ASSET TAG    <assetType>-<serial>, the permanent tag riveted on a
//                   returnable trolley / bin (e.g. TR-1500-0042). The trolley
//                   is assigned to the next open slot of its type, so loaders
//                   never need per-trip labels on returnable packaging, and
//                   every scan becomes an asset-movement record for later
//                   bin/trolley tracking.
//
// STAGING mode runs the same checks at the staging lane while the previous
// truck is still loading, so verification overlaps loading instead of adding
// to it. Order does not matter there, so no sequence warnings.
//
// State is always re-derived from the event log, so offline replay and
// multi-device sync cannot drift.
// ============================================================================

export function deriveState(events = []) {
  const loaded = {}
  const assets = {}
  for (const e of events) {
    if (e.type === 'load' && !loaded[e.huId]) {
      loaded[e.huId] = e
      if (e.assetId) assets[e.assetId] = e.huId
    } else if (e.type === 'unload' && loaded[e.huId]) {
      if (loaded[e.huId].assetId) delete assets[loaded[e.huId].assetId]
      delete loaded[e.huId]
    }
  }
  return { loaded, assets }
}

export function nextUnit(plan, state) {
  return plan.units.find(u => !state.loaded[u.huId]) || null
}

export function progress(plan, state) {
  const done = plan.units.filter(u => state.loaded[u.huId]).length
  return { done, total: plan.units.length, pct: plan.units.length ? (done / plan.units.length) * 100 : 0 }
}

function sequenceWarning(plan, state, unit) {
  const skipped = plan.units.filter(u => u.seq < unit.seq && !state.loaded[u.huId] && u.bay < unit.bay)
  if (!skipped.length) return null
  return `${skipped.length} unit(s) deeper in the truck are still open (first: #${skipped[0].seq}, ${skipped[0].address}). Loading this now may block them.`
}

/**
 * @param {string[]} knownAssetTypes every packaging type in the master, used to tell "wrong type" from "unknown code"
 * @returns {{ ok: boolean, kind: string, message: string, huId?: string, assetId?: string, method?: string, warning?: string }}
 */
export function evaluateScan(plan, state, raw, knownAssetTypes = [], { station = 'dock' } = {}) {
  const code = String(raw || '').trim().toUpperCase()
  if (!code) return { ok: false, kind: 'empty', message: 'Nothing scanned.' }
  const warn = unit => (station === 'staging' ? null : sequenceWarning(plan, state, unit))

  const stack = plan.units.filter(u => u.stackLabel && u.stackLabel === code)
  if (stack.length) {
    const open = stack.filter(u => !state.loaded[u.huId])
    if (!open.length) return { ok: false, kind: 'duplicate', huId: stack[0].huId, message: `Stack ${code} is already loaded.` }
    const first = open.reduce((a, b) => (a.seq < b.seq ? a : b))
    return {
      ok: true, kind: 'stack', method: 'stack', huId: first.huId, huIds: open.map(u => u.huId),
      message: `Stack of ${open.length} → ${first.address}`,
      warning: warn(first),
    }
  }

  const byLabel = plan.units.find(u => u.label === code || u.huId.toUpperCase() === code)
  if (byLabel) {
    if (state.loaded[byLabel.huId]) {
      return { ok: false, kind: 'duplicate', huId: byLabel.huId, message: `#${byLabel.seq} ${byLabel.label} is already loaded.` }
    }
    return {
      ok: true, kind: 'label', method: 'label', huId: byLabel.huId, huIds: [byLabel.huId],
      message: `#${byLabel.seq} → ${byLabel.address}`,
      warning: warn(byLabel),
    }
  }

  // Longest matching type wins so "TR-1500-0042" never matches a type "TR-1".
  const planTypes = [...new Set(plan.units.map(u => u.assetType).filter(Boolean))]
  const matchType = types => types
    .filter(t => code.startsWith(`${t.toUpperCase()}-`) && code.length > t.length + 1)
    .sort((a, b) => b.length - a.length)[0]

  const type = matchType(planTypes)
  if (!type) {
    const other = matchType(knownAssetTypes)
    return other
      ? { ok: false, kind: 'wrong-type', message: `${other} is not on this truck. Do not load ${code}.` }
      : { ok: false, kind: 'unknown', message: `"${code}" is not a plan label or a known asset tag.` }
  }

  if (state.assets[code]) {
    return { ok: false, kind: 'duplicate-asset', assetId: code, message: `${code} was already scanned onto this truck.` }
  }

  // Units inside a stack are covered by the stack label, so a single tag fills a free-standing slot first.
  const open = plan.units.filter(u => u.assetType === type && !state.loaded[u.huId])
  const slot = open.find(u => !u.stackLabel) || open[0]
  if (!slot) {
    const total = plan.units.filter(u => u.assetType === type).length
    return { ok: false, kind: 'type-complete', assetId: code, message: `All ${total} × ${type} are already loaded. Extra unit? Do not load ${code}.` }
  }
  return {
    ok: true, kind: 'asset', method: 'asset', huId: slot.huId, huIds: [slot.huId], assetId: code,
    message: `${code} → #${slot.seq} ${slot.address}`,
    warning: warn(slot),
  }
}

/** Open vs total per packaging type, so a checker sees "TR-1500 6/8" at a glance. */
export function remainingByType(plan, state) {
  const rows = new Map()
  plan.units.forEach(u => {
    const key = u.assetType || u.partNo || 'Loose'
    const r = rows.get(key) || { type: key, done: 0, total: 0 }
    r.total += 1
    if (state.loaded[u.huId]) r.done += 1
    rows.set(key, r)
  })
  return [...rows.values()]
}
