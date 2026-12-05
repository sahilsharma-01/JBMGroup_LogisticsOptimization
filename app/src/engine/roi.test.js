import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeRoi } from './roi.js'

test('per-trip lanes save trips in proportion to the fill gain', () => {
  const r = computeRoi({
    lanes: [{ id: 'a', tripsPerDay: 10, costPerTripInr: 1000, billing: 'per-trip' }],
    manualFillPct: 60,
    plannedFillPct: 75,
    operatingDays: 100,
  })
  // 1 - 60/75 = 20% of 1000 trips
  assert.equal(r.lanes[0].tripsSaved, 200)
  assert.equal(r.freightInr, 200000)
})

test('fixed-contract lanes and no fill gain contribute nothing', () => {
  const lanes = [{ id: 'a', tripsPerDay: 10, costPerTripInr: 1000, billing: 'fixed-monthly' }]
  assert.equal(computeRoi({ lanes, manualFillPct: 60, plannedFillPct: 75 }).freightInr, 0)
  const worse = computeRoi({ lanes: [{ ...lanes[0], billing: 'per-trip' }], manualFillPct: 80, plannedFillPct: 70 })
  assert.equal(worse.freightInr, 0)
  assert.equal(worse.paybackMonths, null)
})

test('payback uses net of run cost', () => {
  const r = computeRoi({
    incidentsAvoidedPerYear: 4, costPerIncidentInr: 300000,
    annualRunCostInr: 600000, oneTimeCostInr: 1200000,
  })
  assert.equal(r.netInr, 600000)
  assert.equal(r.paybackMonths, 24)
})
