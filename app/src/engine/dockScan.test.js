import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveState, evaluateScan, nextUnit, progress, remainingByType } from './dockScan.js'

const plan = {
  units: [
    { huId: 'A/01', seq: 1, bay: 1, label: 'JBM-TR1500-01', assetType: 'TR-1500', address: 'BAY 01' },
    { huId: 'A/02', seq: 2, bay: 1, label: 'JBM-TR1500-02', assetType: 'TR-1500', address: 'BAY 01' },
    { huId: 'B/01', seq: 3, bay: 3, label: 'JBM-KLT4314-03', assetType: 'KLT-4314', address: 'BAY 03' },
  ],
}
const KNOWN = ['TR-1500', 'TR-1800', 'KLT-4314']
const load = (r, extra = {}) => ({ type: 'load', huId: r.huId, assetId: r.assetId, ...extra })

test('asset tag fills next open slot of its type and blocks re-use', () => {
  let events = []
  const r1 = evaluateScan(plan, deriveState(events), 'tr-1500-0042', KNOWN)
  assert.equal(r1.ok, true)
  assert.equal(r1.huId, 'A/01')
  events = [load(r1)]
  const dup = evaluateScan(plan, deriveState(events), 'TR-1500-0042', KNOWN)
  assert.equal(dup.kind, 'duplicate-asset')
  const r2 = evaluateScan(plan, deriveState(events), 'TR-1500-0043', KNOWN)
  assert.equal(r2.huId, 'A/02')
  events.push(load(r2))
  assert.equal(evaluateScan(plan, deriveState(events), 'TR-1500-0044', KNOWN).kind, 'type-complete')
})

test('wrong type vs unknown code', () => {
  const s = deriveState([])
  assert.equal(evaluateScan(plan, s, 'TR-1800-0001', KNOWN).kind, 'wrong-type')
  assert.equal(evaluateScan(plan, s, 'HELLO', KNOWN).kind, 'unknown')
})

test('plan label scan warns when deeper units are skipped', () => {
  const r = evaluateScan(plan, deriveState([]), 'JBM-KLT4314-03', KNOWN)
  assert.equal(r.ok, true)
  assert.match(r.warning, /2 unit/)
  const again = evaluateScan(plan, deriveState([load(r)]), 'JBM-KLT4314-03', KNOWN)
  assert.equal(again.kind, 'duplicate')
})

test('unload event frees the slot and the asset; progress and next', () => {
  const events = [
    { type: 'load', huId: 'A/01', assetId: 'TR-1500-0042' },
    { type: 'unload', huId: 'A/01' },
    { type: 'load', huId: 'A/02' },
  ]
  const s = deriveState(events)
  assert.equal(nextUnit(plan, s).huId, 'A/01')
  assert.equal(progress(plan, s).done, 1)
  assert.equal(evaluateScan(plan, s, 'TR-1500-0042', KNOWN).ok, true)
})

test('stack label loads every open unit in the column; staging skips order warnings', () => {
  const p = {
    units: [
      { huId: 'T/01', seq: 1, bay: 1, label: 'JBM-TR1500-01', assetType: 'TR-1500', address: 'BAY 01' },
      { huId: 'K/01', seq: 2, bay: 4, label: 'JBM-KLT-02', assetType: 'KLT-4314', stackLabel: 'JBM-KLT-S02', address: 'BAY 04' },
      { huId: 'K/02', seq: 3, bay: 4, label: 'JBM-KLT-03', assetType: 'KLT-4314', stackLabel: 'JBM-KLT-S02', address: 'BAY 04' },
    ],
  }
  const dock = evaluateScan(p, deriveState([]), 'jbm-klt-s02')
  assert.deepEqual(dock.huIds, ['K/01', 'K/02'])
  assert.match(dock.warning, /1 unit/)
  const staged = evaluateScan(p, deriveState([]), 'JBM-KLT-S02', [], { station: 'staging' })
  assert.equal(staged.warning, null)
  const partly = deriveState([{ type: 'load', huId: 'K/01' }])
  assert.deepEqual(evaluateScan(p, partly, 'JBM-KLT-S02').huIds, ['K/02'])
  const all = deriveState([{ type: 'load', huId: 'K/01' }, { type: 'load', huId: 'K/02' }])
  assert.equal(evaluateScan(p, all, 'JBM-KLT-S02').kind, 'duplicate')
  assert.deepEqual(remainingByType(p, partly), [
    { type: 'TR-1500', done: 0, total: 1 },
    { type: 'KLT-4314', done: 1, total: 2 },
  ])
})

test('a single asset tag prefers a free-standing slot over one inside a stack', () => {
  const p = {
    units: [
      { huId: 'S/01', seq: 1, bay: 1, label: 'L1', assetType: 'ST-1200', stackLabel: 'STK-1', address: 'B1' },
      { huId: 'S/02', seq: 2, bay: 1, label: 'L2', assetType: 'ST-1200', stackLabel: 'STK-1', address: 'B1' },
      { huId: 'S/03', seq: 3, bay: 2, label: 'L3', assetType: 'ST-1200', address: 'B2' },
    ],
  }
  assert.equal(evaluateScan(p, deriveState([]), 'ST-1200-0007').huId, 'S/03')
  const after = deriveState([{ type: 'load', huId: 'S/03', assetId: 'ST-1200-0007' }])
  assert.equal(evaluateScan(p, after, 'ST-1200-0008').huId, 'S/01')
})
