import { useMemo, useState } from 'react'
import {
  BIN_PRESETS,
  loadTrolleyMaster,
  saveTrolleyMaster,
} from '../../data/unitMasters'

const MODES = [
  { id: 'trolley', label: 'Trolley' },
  { id: 'bins', label: 'Bins' },
  { id: 'loose', label: 'Loose' },
]

const num = (v, fallback = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/**
 * Converts a simplified cargo entry (trolley, bin, or loose) into the
 * { id, part, order } structure consumed by solveLoadPlan().
 */
export function buildCustomUnit(entry) {
  const qty = Math.max(1, Math.round(num(entry.qty, 1)))
  const l = Math.max(100, Math.round(num(entry.lengthMm, 1200)))
  const w = Math.max(100, Math.round(num(entry.widthMm, 1000)))
  const h = Math.max(100, Math.round(num(entry.heightMm, 1000)))
  const tareKg = Math.max(0, num(entry.tareKg, 0))
  const cargoKg = Math.max(1, num(entry.cargoKg, 100))
  const grossPerUnit = cargoKg + tareKg
  const volPerUnit = (l * w * h) / 1e9
  const id = entry.id
  const partId = `${id}-PART`

  return {
    id,
    mode: entry.mode, // 'trolley' | 'bins' | 'loose'
    qty,
    entry,
    part: {
      id: partId,
      name: entry.name,
      partNo: entry.code || id,
      category: entry.mode === 'trolley' ? 'Trolley' : entry.mode === 'bins' ? 'Bins' : 'Loose',
      oemModel: '',
      weight: cargoKg,
      volume: volPerUnit,
      containerType: entry.packaging || (
        entry.mode === 'trolley'
          ? 'Panel Trolley (TR-1800)'
          : entry.mode === 'bins'
            ? 'Euro KLT Stacking Bins (KLT-4314)'
            : 'Steel Stillage (ST-1200)'
      ),
      unitsPerContainer: 1,
      containerTareKg: tareKg,
      containerDimensions: { lengthMm: l, widthMm: w, heightMm: h },
      maxStackTiers: entry.stackable ? Math.max(2, entry.maxStackTiers || 4) : 1,
      colorCode: entry.mode === 'trolley' ? '#2563eb' : entry.mode === 'bins' ? '#0d9488' : '#d97706',
      fragility: entry.mode,
    },
    order: {
      id,
      customerId: entry.customerId || 'CUST-MSIL-MNS',
      partId,
      quantity: qty,
      weight: grossPerUnit * qty,
      volume: volPerUnit * qty,
      bins: qty,
      containerType: entry.packaging || 'Panel Trolley (TR-1800)',
      priority: 'high',
      status: 'qa-passed',
      dueTime: '14:00',
      poNumber: entry.mode.toUpperCase(),
      sapRef: entry.sapRef || '—',
      // Returnable packaging type, matched against permanent asset tags at the dock.
      assetType: entry.assetType || (entry.mode !== 'loose' ? entry.code : null) || null,
      lineInfo: `${entry.mode} · ${l}×${w}×${h} mm`,
      notes: '',
      __custom: true,
      __overrideSpec: {
        topLoadCapacityKg: entry.stackable ? Math.max(grossPerUnit * 3, entry.topLoadCapacityKg || 1500) : 0,
        rotatableYaw: entry.rotatableYaw !== false,
      },
    },
  }
}

export default function LoadBuilderPanel({
  customEntries,
  onChangeCustomEntries,
  plan,
  onClearAll,
}) {
  const [mode, setMode] = useState('trolley')
  const [trolleyMaster, setTrolleyMaster] = useState(loadTrolleyMaster)

  // Trolley mode state
  const [selectedTrolleyId, setSelectedTrolleyId] = useState(() => trolleyMaster[0]?.id || 'TR-1800')
  const [trolleyQty, setTrolleyQty] = useState(4)
  const [trolleyCargoKg, setTrolleyCargoKg] = useState(() => trolleyMaster[0]?.defaultCargoKg ?? 240)
  const [showNewTrolley, setShowNewTrolley] = useState(false)
  const [newTrolley, setNewTrolley] = useState({
    name: '',
    lengthMm: 1600,
    widthMm: 1100,
    heightMm: 1300,
    tareKg: 70,
    defaultCargoKg: 250,
    stackable: false,
    rotatableYaw: true,
  })

  // Bins mode state
  const [binPresetId, setBinPresetId] = useState(BIN_PRESETS[0].id)
  const [binForm, setBinForm] = useState({
    name: BIN_PRESETS[0].name,
    lengthMm: BIN_PRESETS[0].lengthMm,
    widthMm: BIN_PRESETS[0].widthMm,
    heightMm: BIN_PRESETS[0].heightMm,
    tareKg: BIN_PRESETS[0].tareKg,
    cargoKg: BIN_PRESETS[0].defaultCargoKg,
    qty: 24,
    stackable: true,
    maxStackTiers: BIN_PRESETS[0].maxStackTiers,
    topLoadCapacityKg: BIN_PRESETS[0].topLoadCapacityKg,
    packaging: BIN_PRESETS[0].packaging,
  })

  // Loose mode state
  const [looseForm, setLooseForm] = useState({
    name: 'Loose Stamped Assembly',
    lengthMm: 1100,
    widthMm: 800,
    heightMm: 650,
    cargoKg: 140,
    qty: 8,
    stackable: true,
  })

  const activeTrolley = useMemo(
    () => trolleyMaster.find(t => t.id === selectedTrolleyId) || trolleyMaster[0],
    [trolleyMaster, selectedTrolleyId],
  )

  const handleSelectTrolley = (id) => {
    setSelectedTrolleyId(id)
    const found = trolleyMaster.find(t => t.id === id)
    if (found) setTrolleyCargoKg(found.defaultCargoKg)
  }

  const handleSaveMasterTrolley = (e) => {
    e.preventDefault()
    if (!newTrolley.name.trim()) return
    const id = `TR-${Date.now().toString().slice(-4)}`
    const item = {
      id,
      name: newTrolley.name.trim(),
      lengthMm: Math.max(200, Math.round(num(newTrolley.lengthMm, 1200))),
      widthMm: Math.max(200, Math.round(num(newTrolley.widthMm, 1000))),
      heightMm: Math.max(200, Math.round(num(newTrolley.heightMm, 1200))),
      tareKg: Math.max(0, num(newTrolley.tareKg, 60)),
      defaultCargoKg: Math.max(1, num(newTrolley.defaultCargoKg, 200)),
      maxStackTiers: newTrolley.stackable ? 2 : 1,
      topLoadCapacityKg: newTrolley.stackable ? 1200 : 0,
      rotatableYaw: newTrolley.rotatableYaw,
      packaging: 'Panel Trolley (TR-1800)',
      isCustomMaster: true,
    }
    const next = [...trolleyMaster, item]
    setTrolleyMaster(next)
    saveTrolleyMaster(next)
    setSelectedTrolleyId(id)
    setTrolleyCargoKg(item.defaultCargoKg)
    setShowNewTrolley(false)
    setNewTrolley({
      name: '',
      lengthMm: 1600,
      widthMm: 1100,
      heightMm: 1300,
      tareKg: 70,
      defaultCargoKg: 250,
      stackable: false,
      rotatableYaw: true,
    })
  }

  const addTrolleyToLoad = () => {
    if (!activeTrolley) return
    const entry = {
      id: `LOAD-TR-${Date.now().toString().slice(-5)}`,
      mode: 'trolley',
      code: activeTrolley.id,
      name: activeTrolley.name,
      lengthMm: activeTrolley.lengthMm,
      widthMm: activeTrolley.widthMm,
      heightMm: activeTrolley.heightMm,
      tareKg: activeTrolley.tareKg,
      cargoKg: Math.max(1, num(trolleyCargoKg, activeTrolley.defaultCargoKg)),
      qty: Math.max(1, Math.round(num(trolleyQty, 1))),
      stackable: activeTrolley.maxStackTiers > 1,
      maxStackTiers: activeTrolley.maxStackTiers,
      topLoadCapacityKg: activeTrolley.topLoadCapacityKg,
      rotatableYaw: activeTrolley.rotatableYaw,
      packaging: activeTrolley.packaging,
    }
    onChangeCustomEntries([...customEntries, entry])
  }

  const applyBinPreset = (presetId) => {
    setBinPresetId(presetId)
    if (presetId === 'CUSTOM') return
    const p = BIN_PRESETS.find(b => b.id === presetId)
    if (!p) return
    setBinForm(f => ({
      ...f,
      name: p.name,
      lengthMm: p.lengthMm,
      widthMm: p.widthMm,
      heightMm: p.heightMm,
      tareKg: p.tareKg,
      cargoKg: p.defaultCargoKg,
      stackable: p.maxStackTiers > 1,
      maxStackTiers: p.maxStackTiers,
      topLoadCapacityKg: p.topLoadCapacityKg,
      packaging: p.packaging,
    }))
  }

  const addBinsToLoad = () => {
    const entry = {
      id: `LOAD-BIN-${Date.now().toString().slice(-5)}`,
      mode: 'bins',
      code: binPresetId,
      name: binForm.name.trim() || 'Bins',
      lengthMm: Math.max(150, Math.round(num(binForm.lengthMm, 600))),
      widthMm: Math.max(150, Math.round(num(binForm.widthMm, 400))),
      heightMm: Math.max(100, Math.round(num(binForm.heightMm, 280))),
      tareKg: Math.max(0, num(binForm.tareKg, 3)),
      cargoKg: Math.max(1, num(binForm.cargoKg, 20)),
      qty: Math.max(1, Math.round(num(binForm.qty, 1))),
      stackable: binForm.stackable,
      maxStackTiers: binForm.stackable ? Math.max(2, binForm.maxStackTiers || 4) : 1,
      topLoadCapacityKg: binForm.stackable ? (binForm.topLoadCapacityKg || 500) : 0,
      rotatableYaw: true,
      packaging: binForm.packaging || 'Euro KLT Stacking Bins (KLT-4314)',
    }
    onChangeCustomEntries([...customEntries, entry])
  }

  const addLooseToLoad = () => {
    const entry = {
      id: `LOAD-LOOSE-${Date.now().toString().slice(-5)}`,
      mode: 'loose',
      code: 'LOOSE',
      name: looseForm.name.trim() || 'Loose Cargo',
      lengthMm: Math.max(150, Math.round(num(looseForm.lengthMm, 1000))),
      widthMm: Math.max(150, Math.round(num(looseForm.widthMm, 800))),
      heightMm: Math.max(100, Math.round(num(looseForm.heightMm, 600))),
      tareKg: 0,
      cargoKg: Math.max(1, num(looseForm.cargoKg, 100)),
      qty: Math.max(1, Math.round(num(looseForm.qty, 1))),
      stackable: looseForm.stackable,
      maxStackTiers: looseForm.stackable ? 4 : 1,
      topLoadCapacityKg: looseForm.stackable ? 1500 : 0,
      rotatableYaw: true,
      packaging: 'Steel Stillage (ST-1200)',
    }
    onChangeCustomEntries([...customEntries, entry])
  }

  const updateEntryQty = (id, delta) => {
    onChangeCustomEntries(
      customEntries.map(e => (e.id === id ? { ...e, qty: Math.max(1, e.qty + delta) } : e)),
    )
  }

  const removeEntry = (id) => {
    onChangeCustomEntries(customEntries.filter(e => e.id !== id))
  }

  return (
    <div className="lb-wrap">
      {/* Mode Selector */}
      <div className="lb-modes lb-modes-3">
        {MODES.map(m => (
          <button
            key={m.id}
            className={`lb-mode-btn ${mode === m.id ? 'active' : ''}`}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Mode 1: TROLLEY (with Trolley Master) */}
      {mode === 'trolley' && (
        <div className="lb-card">
          <div className="lb-card-head">
            <span>Trolley Master Size</span>
            <button
              type="button"
              className="lb-link-btn"
              onClick={() => setShowNewTrolley(s => !s)}
            >
              {showNewTrolley ? 'Cancel' : '+ New Trolley Size'}
            </button>
          </div>

          {showNewTrolley ? (
            <form className="lb-master-form" onSubmit={handleSaveMasterTrolley}>
              <label className="lb-field">
                <span>Trolley Name</span>
                <input
                  required
                  placeholder="e.g. Door Frame Trolley (TR-1600)"
                  value={newTrolley.name}
                  onChange={e => setNewTrolley(s => ({ ...s, name: e.target.value }))}
                />
              </label>
              <div className="lb-grid-3">
                <label className="lb-field">
                  <span>L (mm)</span>
                  <input type="number" value={newTrolley.lengthMm} onChange={e => setNewTrolley(s => ({ ...s, lengthMm: e.target.value }))} />
                </label>
                <label className="lb-field">
                  <span>W (mm)</span>
                  <input type="number" value={newTrolley.widthMm} onChange={e => setNewTrolley(s => ({ ...s, widthMm: e.target.value }))} />
                </label>
                <label className="lb-field">
                  <span>H (mm)</span>
                  <input type="number" value={newTrolley.heightMm} onChange={e => setNewTrolley(s => ({ ...s, heightMm: e.target.value }))} />
                </label>
              </div>
              <div className="lb-grid-2">
                <label className="lb-field">
                  <span>Tare (kg)</span>
                  <input type="number" value={newTrolley.tareKg} onChange={e => setNewTrolley(s => ({ ...s, tareKg: e.target.value }))} />
                </label>
                <label className="lb-field">
                  <span>Default Cargo (kg)</span>
                  <input type="number" value={newTrolley.defaultCargoKg} onChange={e => setNewTrolley(s => ({ ...s, defaultCargoKg: e.target.value }))} />
                </label>
              </div>
              <div className="lb-checks">
                <label><input type="checkbox" checked={newTrolley.stackable} onChange={e => setNewTrolley(s => ({ ...s, stackable: e.target.checked }))} /> Stackable</label>
                <label><input type="checkbox" checked={newTrolley.rotatableYaw} onChange={e => setNewTrolley(s => ({ ...s, rotatableYaw: e.target.checked }))} /> Turn 90°</label>
              </div>
              <button type="submit" className="btn btn-primary btn-sm" style={{ width: '100%' }}>
                Save to Trolley Master
              </button>
            </form>
          ) : (
            <>
              <select
                className="lb-select"
                value={selectedTrolleyId}
                onChange={e => handleSelectTrolley(e.target.value)}
              >
                {trolleyMaster.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.lengthMm}×{t.widthMm}×{t.heightMm} mm
                  </option>
                ))}
              </select>

              {activeTrolley && (
                <div className="lb-spec-pill">
                  <span>{activeTrolley.lengthMm}×{activeTrolley.widthMm}×{activeTrolley.heightMm} mm</span>
                  <span>Tare {activeTrolley.tareKg} kg</span>
                  <span>{activeTrolley.maxStackTiers > 1 ? 'Stackable' : 'Floor-only'}</span>
                </div>
              )}

              <div className="lb-grid-2">
                <label className="lb-field">
                  <span>Quantity (Trolleys)</span>
                  <input
                    type="number"
                    min={1}
                    value={trolleyQty}
                    onChange={e => setTrolleyQty(e.target.value)}
                  />
                </label>
                <label className="lb-field">
                  <span>Cargo Wt / Unit (kg)</span>
                  <input
                    type="number"
                    min={1}
                    value={trolleyCargoKg}
                    onChange={e => setTrolleyCargoKg(e.target.value)}
                  />
                </label>
              </div>

              <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={addTrolleyToLoad}>
                + Add Trolleys to Load
              </button>
            </>
          )}
        </div>
      )}

      {/* Mode 2: BINS */}
      {mode === 'bins' && (
        <div className="lb-card">
          <div className="lb-card-head">
            <span>Bin / Crate Type</span>
          </div>
          <select
            className="lb-select"
            value={binPresetId}
            onChange={e => applyBinPreset(e.target.value)}
          >
            {BIN_PRESETS.map(b => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
            <option value="CUSTOM">Custom Bin Dimensions…</option>
          </select>

          <div className="lb-grid-3">
            <label className="lb-field">
              <span>L (mm)</span>
              <input type="number" value={binForm.lengthMm} onChange={e => setBinForm(f => ({ ...f, lengthMm: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>W (mm)</span>
              <input type="number" value={binForm.widthMm} onChange={e => setBinForm(f => ({ ...f, widthMm: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>H (mm)</span>
              <input type="number" value={binForm.heightMm} onChange={e => setBinForm(f => ({ ...f, heightMm: e.target.value }))} />
            </label>
          </div>

          <div className="lb-grid-2">
            <label className="lb-field">
              <span>Quantity (Bins)</span>
              <input type="number" min={1} value={binForm.qty} onChange={e => setBinForm(f => ({ ...f, qty: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>Cargo Wt / Bin (kg)</span>
              <input type="number" min={1} value={binForm.cargoKg} onChange={e => setBinForm(f => ({ ...f, cargoKg: e.target.value }))} />
            </label>
          </div>

          <div className="lb-checks">
            <label>
              <input
                type="checkbox"
                checked={binForm.stackable}
                onChange={e => setBinForm(f => ({ ...f, stackable: e.target.checked }))}
              />
              Stackable (fills vertical airspace)
            </label>
          </div>

          <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={addBinsToLoad}>
            + Add Bins to Load
          </button>
        </div>
      )}

      {/* Mode 3: LOOSE */}
      {mode === 'loose' && (
        <div className="lb-card">
          <div className="lb-card-head">
            <span>Loose Cargo Item</span>
          </div>
          <label className="lb-field">
            <span>Item Description</span>
            <input
              value={looseForm.name}
              onChange={e => setLooseForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Exhaust Sub-Assembly"
            />
          </label>
          <div className="lb-grid-3">
            <label className="lb-field">
              <span>L (mm)</span>
              <input type="number" value={looseForm.lengthMm} onChange={e => setLooseForm(f => ({ ...f, lengthMm: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>W (mm)</span>
              <input type="number" value={looseForm.widthMm} onChange={e => setLooseForm(f => ({ ...f, widthMm: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>H (mm)</span>
              <input type="number" value={looseForm.heightMm} onChange={e => setLooseForm(f => ({ ...f, heightMm: e.target.value }))} />
            </label>
          </div>
          <div className="lb-grid-2">
            <label className="lb-field">
              <span>Quantity</span>
              <input type="number" min={1} value={looseForm.qty} onChange={e => setLooseForm(f => ({ ...f, qty: e.target.value }))} />
            </label>
            <label className="lb-field">
              <span>Weight / Unit (kg)</span>
              <input type="number" min={1} value={looseForm.cargoKg} onChange={e => setLooseForm(f => ({ ...f, cargoKg: e.target.value }))} />
            </label>
          </div>
          <div className="lb-checks">
            <label>
              <input
                type="checkbox"
                checked={looseForm.stackable}
                onChange={e => setLooseForm(f => ({ ...f, stackable: e.target.checked }))}
              />
              Stackable
            </label>
          </div>
          <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={addLooseToLoad}>
            + Add Loose Cargo
          </button>
        </div>
      )}

      {/* Active Load Manifest */}
      <div className="lb-manifest">
        <div className="lb-manifest-head">
          <strong>3. Load List ({customEntries.length})</strong>
          {customEntries.length > 0 && (
            <button type="button" className="lb-link-btn danger" onClick={onClearAll}>
              Clear all
            </button>
          )}
        </div>

        {customEntries.length === 0 ? (
          <div className="lb-empty">Add Trolleys, Bins, or Loose cargo above.</div>
        ) : (
          <div className="lb-manifest-list">
            {customEntries.map(e => {
              const left = plan?.rejected?.filter(r => r.orderId === e.id).length || 0
              return (
                <div key={e.id} className="lb-item">
                  <div className="lb-item-main">
                    <div className="lb-item-top">
                      <span className={`lb-tag ${e.mode}`}>{e.mode.toUpperCase()}</span>
                      <span className="lb-item-name">{e.name}</span>
                      {left > 0 && <span className="status-pill red">{left} didn't fit</span>}
                    </div>
                    <div className="lb-item-sub">
                      {e.lengthMm}×{e.widthMm}×{e.heightMm} · {e.cargoKg + e.tareKg} kg
                    </div>
                  </div>
                  <div className="lb-item-actions">
                    <button type="button" onClick={() => updateEntryQty(e.id, -1)}>−</button>
                    <span>{e.qty}</span>
                    <button type="button" onClick={() => updateEntryQty(e.id, 1)}>+</button>
                    <button type="button" className="del" onClick={() => removeEntry(e.id)}>×</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

