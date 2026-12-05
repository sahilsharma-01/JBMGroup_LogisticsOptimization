import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stacksOf } from './labels.js'

test('only multi-unit packer columns become stacks, labelled from the first unit loaded', () => {
  const seq = [
    { huId: 'a', loadSeq: 4, colId: 'C1', placedBy: 'column', partNo: 'B-PILLAR' },
    { huId: 'b', loadSeq: 3, colId: 'C1', placedBy: 'column', partNo: 'B-PILLAR' },
    { huId: 'c', loadSeq: 1, colId: 'C2', placedBy: 'column', partNo: 'TR' },
    { huId: 'd', loadSeq: 5, colId: 'C1', placedBy: 'air-void', partNo: 'X' },
  ]
  const s = stacksOf(seq)
  assert.equal(s.get('a').label, 'JBM-BPILLAR-S03')
  assert.deepEqual(s.get('b').huIds, ['a', 'b'])
  assert.equal(s.has('c'), false)
  assert.equal(s.has('d'), false)
})

test('void-fill bins stacked on the same part form one stack; a different part breaks it', () => {
  const seq = [
    { huId: 'k1', loadSeq: 10, placedBy: 'floor-void', colId: 'V-k1', partNo: 'PILLAR' },
    { huId: 'k2', loadSeq: 11, placedBy: 'air-void', onSurface: 'TOP-k1', partNo: 'PILLAR' },
    { huId: 'k3', loadSeq: 12, placedBy: 'air-void', onSurface: 'TOP-k2', partNo: 'PILLAR' },
    { huId: 'x1', loadSeq: 13, placedBy: 'air-void', onSurface: 'TOP-k3', partNo: 'OTHER' },
    { huId: 'c1', loadSeq: 1, placedBy: 'column', colId: 'C9', partNo: 'PILLAR' },
    { huId: 'k4', loadSeq: 14, placedBy: 'air-void', onSurface: 'TOP-C9', partNo: 'PILLAR' },
  ]
  const s = stacksOf(seq)
  assert.deepEqual(s.get('k3').huIds, ['k1', 'k2', 'k3'])
  assert.equal(s.get('k1').label, 'JBM-PILLAR-S10')
  assert.equal(s.has('x1'), false)
  assert.deepEqual(s.get('k4').huIds, ['c1', 'k4'])
})
