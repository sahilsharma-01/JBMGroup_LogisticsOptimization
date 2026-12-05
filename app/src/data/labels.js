// Plan label strings. Kept free of Three.js so dock and batch pages stay light.

const prefixOf = p => (p.partNo || p.packagingCode || 'UNIT').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 7)

/** One handling unit, e.g. "JBM-TR1500-01". */
export function getUnitBarcode(p) {
  if (!p) return 'JBM-UNIT-00'
  const seq = String(p.loadSeq || p.huId?.match(/\d+$/)?.[0] || '1').padStart(2, '0')
  return `JBM-${prefixOf(p)}-${seq}`
}

/**
 * Groups a load sequence into stacks: units the packer built into one column.
 * A stack gets one label ("JBM-<part>-S<first seq>") so a 6-high bin column is
 * one scan, not six. Single units return no stack.
 * @returns {Map<string, { stackId: string, label: string, huIds: string[] }>} keyed by huId
 */
export function stacksOf(loadSequence) {
  // A stack is either a packer column, or a chain of void-fill units each sitting
  // on the top face ("TOP-<id>") of the same part below it.
  const byHu = new Map(loadSequence.map(p => [p.huId, p]))
  const colRoot = colId => `COL:${colId}`
  const rootOf = (p, depth = 0) => {
    if (p.placedBy === 'column' && p.colId) return colRoot(p.colId)
    const below = p.placedBy === 'air-void' && p.onSurface?.startsWith('TOP-') ? p.onSurface.slice(4) : null
    if (!below || depth > 20) return p.huId
    const support = byHu.get(below)
    if (support) return support.partNo === p.partNo ? rootOf(support, depth + 1) : p.huId
    // Sitting on a column top: same part as the column → same stack.
    const colUnit = loadSequence.find(u => u.placedBy === 'column' && u.colId === below)
    return colUnit && colUnit.partNo === p.partNo ? colRoot(below) : p.huId
  }
  const byCol = new Map()
  loadSequence.forEach(p => {
    const root = rootOf(p)
    byCol.set(root, [...(byCol.get(root) || []), p])
  })
  const out = new Map()
  for (const [colId, units] of byCol) {
    if (units.length < 2) continue
    const first = units.reduce((a, b) => (a.loadSeq < b.loadSeq ? a : b))
    const stack = { stackId: colId, label: `JBM-${prefixOf(first)}-S${String(first.loadSeq).padStart(2, '0')}`, huIds: units.map(u => u.huId) }
    units.forEach(u => out.set(u.huId, stack))
  }
  return out
}
