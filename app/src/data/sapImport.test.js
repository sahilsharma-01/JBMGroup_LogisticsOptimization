import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSapDeliveries } from './sapImport.js'

const MASTERS = [
  { id: 'TR-1500', mode: 'trolley', lengthMm: 1500, widthMm: 1000, heightMm: 1200, tareKg: 72, defaultCargoKg: 320, maxStackTiers: 1, packaging: 'Panel Trolley (TR-1800)' },
  { id: 'KLT-4314', mode: 'bins', lengthMm: 600, widthMm: 400, heightMm: 280, tareKg: 2.8, defaultCargoKg: 18, maxStackTiers: 6, topLoadCapacityKg: 60, packaging: 'Euro KLT Stacking Bins (KLT-4314)' },
]

test('technical headers, semicolons, packs from pieces, grouped lines', () => {
  const csv = [
    'VBELN;MATNR;ARKTX;LFIMG;VHILM;Pcs/Pack;NTGEW',
    '80012345;61100-M55;Front Subframe;12;TR-1500;4;960',
    '80012345;61100-M55;Front Subframe;8;tr-1500;4;640',
    '80012345;B-PILLAR;B Pillar LH;"1.200,0";KLT-4314;20;',
  ].join('\n')
  const r = parseSapDeliveries(csv, MASTERS)
  assert.deepEqual(r.errors, [])
  assert.equal(r.entries.length, 2)
  const trolley = r.entries.find(e => e.assetType === 'TR-1500')
  assert.equal(trolley.qty, 5) // 3 + 2 packs
  assert.equal(trolley.cargoKg, 320) // 1600 kg / 5 packs
  assert.equal(trolley.weightSource, 'sap')
  assert.equal(trolley.sapRef, '80012345')
  const bins = r.entries.find(e => e.assetType === 'KLT-4314')
  assert.equal(bins.qty, 60) // 1200 / 20
  assert.equal(bins.weightSource, 'master-default')
  assert.equal(bins.stackable, true)
})

test('unknown packaging and bad quantities are reported, not guessed', () => {
  const csv = 'Delivery,Material,Qty,Packaging\n1,A,5,XX-1\n1,B,abc,TR-1500\n1,C,2,TR-1500'
  const r = parseSapDeliveries(csv, MASTERS)
  assert.equal(r.entries.length, 1)
  assert.equal(r.errors.length, 2)
  assert.match(r.errors[0], /XX-1/)
})

test('missing required columns', () => {
  const r = parseSapDeliveries('Delivery,Material\n1,A', MASTERS)
  assert.match(r.errors[0], /qty, packaging/)
})
