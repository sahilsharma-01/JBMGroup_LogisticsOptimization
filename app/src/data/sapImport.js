// ============================================================================
// SAP OUTBOUND DELIVERY IMPORT (read-only bridge)
// ----------------------------------------------------------------------------
// Accepts the delivery-item list exported from SAP (VL06O / LIPS ALV →
// "Spreadsheet" or "Local file"), comma, semicolon or tab separated. Column
// headers may be the business labels or the technical field names.
//
// Required: Delivery (VBELN), Material (MATNR), Qty (LFIMG),
//           Packaging (VHILM) — must match a Trolley Master / Bin id.
// Optional: Ship-to (KUNNR), Description (ARKTX), Pcs/Pack,
//           Net weight kg for the whole line (NTGEW).
//
// shortcut: CSV file drop instead of OData; upgrade to the S/4 delivery API
// (API_OUTBOUND_DELIVERY_SRV) once SAP Basis grants a technical user.
// ============================================================================

const ALIASES = {
  delivery: ['delivery', 'vbeln', 'outbound delivery'],
  shipTo: ['ship-to', 'shipto', 'ship-to party', 'kunnr', 'customer'],
  material: ['material', 'matnr', 'part', 'part no'],
  description: ['description', 'arktx', 'material description'],
  qty: ['qty', 'quantity', 'lfimg', 'delivery quantity'],
  packaging: ['packaging', 'packaging code', 'packagingcode', 'vhilm', 'packaging material', 'hu type'],
  perPack: ['pcs/pack', 'pieces per pack', 'piecesperpack', 'qty per pack'],
  weightKg: ['net weight', 'net weight kg', 'netweightkg', 'ntgew'],
}

function detectDelimiter(line) {
  const counts = [',', ';', '\t'].map(d => [d, line.split(d).length])
  return counts.sort((a, b) => b[1] - a[1])[0][0]
}

function splitRow(line, delim) {
  const out = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i += 1 } else quoted = !quoted
    } else if (ch === delim && !quoted) {
      out.push(cur.trim()); cur = ''
    } else cur += ch
  }
  out.push(cur.trim())
  return out
}

function toNumber(raw, delim) {
  let s = String(raw ?? '').replace(/\s/g, '')
  if (!s) return NaN
  // Both separators present: whichever comes last is the decimal mark (1,234.5 or 1.234,5).
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (s.includes(',') && delim !== ',') s = s.replace(',', '.')
  return Number(s)
}

/**
 * @param {string} text  CSV content
 * @param {Array} masters  packaging masters ({ id, lengthMm, widthMm, heightMm, tareKg, defaultCargoKg, maxStackTiers, topLoadCapacityKg, rotatableYaw, packaging, mode })
 * @returns {{ entries: object[], errors: string[], deliveries: string[] }}
 */
export function parseSapDeliveries(text, masters) {
  const lines = String(text || '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return { entries: [], errors: ['File has no data rows.'], deliveries: [] }

  const delim = detectDelimiter(lines[0])
  const header = splitRow(lines[0], delim).map(h => h.toLowerCase())
  const col = {}
  for (const [key, names] of Object.entries(ALIASES)) {
    col[key] = header.findIndex(h => names.includes(h))
  }
  const missing = ['delivery', 'material', 'qty', 'packaging'].filter(k => col[k] < 0)
  if (missing.length) {
    return { entries: [], errors: [`Missing column(s): ${missing.join(', ')}`], deliveries: [] }
  }

  const byId = new Map(masters.map(m => [m.id.toUpperCase(), m]))
  const groups = new Map()
  const errors = []

  lines.slice(1).forEach((line, i) => {
    const row = splitRow(line, delim)
    const rowNo = i + 2
    const get = k => (col[k] >= 0 ? row[col[k]] ?? '' : '')
    const delivery = get('delivery')
    const material = get('material')
    const packCode = get('packaging').toUpperCase()
    const qty = toNumber(get('qty'), delim)
    if (!delivery || !material) { errors.push(`Row ${rowNo}: delivery or material is blank.`); return }
    if (!(qty > 0)) { errors.push(`Row ${rowNo}: quantity "${get('qty')}" is not a positive number.`); return }
    const master = byId.get(packCode)
    // Never guess dimensions: an unknown pack would produce a plan that cannot be loaded.
    if (!master) { errors.push(`Row ${rowNo}: packaging "${packCode || '(blank)'}" is not in the Trolley/Bin master.`); return }

    const perPack = toNumber(get('perPack'), delim)
    const packs = perPack > 0 ? Math.ceil(qty / perPack) : Math.ceil(qty)
    const lineKg = toNumber(get('weightKg'), delim)

    const key = `${delivery}|${material}|${master.id}`
    const g = groups.get(key) || {
      delivery, material, master,
      shipTo: get('shipTo'),
      description: get('description') || material,
      packs: 0, lineKg: 0, hasWeight: true,
    }
    g.packs += packs
    if (lineKg > 0) g.lineKg += lineKg
    else g.hasWeight = false
    groups.set(key, g)
  })

  const entries = [...groups.values()].map(g => {
    const m = g.master
    const cargoKg = g.hasWeight && g.lineKg > 0 ? g.lineKg / g.packs : m.defaultCargoKg
    return {
      id: `SAP-${g.delivery}-${g.material}-${m.id}`.replace(/[^A-Za-z0-9-]/g, ''),
      mode: m.mode,
      code: g.material,
      assetType: m.id,
      name: `${g.description} · ${m.id}`,
      lengthMm: m.lengthMm,
      widthMm: m.widthMm,
      heightMm: m.heightMm,
      tareKg: m.tareKg,
      cargoKg: Math.round(cargoKg * 10) / 10,
      weightSource: g.hasWeight && g.lineKg > 0 ? 'sap' : 'master-default',
      qty: g.packs,
      stackable: (m.maxStackTiers || 1) > 1,
      maxStackTiers: m.maxStackTiers || 1,
      topLoadCapacityKg: m.topLoadCapacityKg || 0,
      rotatableYaw: m.rotatableYaw !== false,
      packaging: m.packaging,
      sapRef: g.delivery,
      shipTo: g.shipTo,
    }
  })

  return { entries, errors, deliveries: [...new Set(entries.map(e => e.sapRef))] }
}
