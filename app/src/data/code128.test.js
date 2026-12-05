import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CODE128_PATTERNS, code128Values, encodeCode128 } from './code128.js'

test('pattern table is complete, unique and correctly sized', () => {
  assert.equal(CODE128_PATTERNS.length, 107)
  assert.equal(new Set(CODE128_PATTERNS).size, 107)
  CODE128_PATTERNS.forEach((p, i) => {
    const sum = [...p].reduce((s, d) => s + Number(d), 0)
    assert.equal(sum, i === 106 ? 13 : 11, `pattern ${i}`)
  })
})

test('checksum: "PJJ123C" in subset B', () => {
  // 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879; 879 mod 103 = 55
  const v = code128Values('PJJ123C')
  assert.equal(v[0], 104)
  assert.equal(v.at(-2), 55)
  assert.equal(v.at(-1), 106)
})

test('symbol width is 11 modules per symbol plus a 13-module stop', () => {
  const bars = encodeCode128('JBM-TR1500-01')
  const modules = bars.reduce((s, w) => s + w, 0)
  assert.equal(modules, (13 + 2) * 11 + 13)
  assert.equal(bars.length % 2, 1) // starts and ends on a bar
})
