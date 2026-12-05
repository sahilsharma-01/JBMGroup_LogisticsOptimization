import { useMemo, useState } from 'react'
import { encodeBarcodePattern, getUnitBarcode } from '../../data/barcode'

function BarcodeMiniSvg({ code }) {
  const bars = useMemo(() => encodeBarcodePattern(code), [code])
  const rects = []
  const QUIET = 10 // Code 128 needs ≥10 modules of quiet zone each side to scan
  let x = QUIET
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) rects.push({ x, w })
    x += w
  })
  return (
    <div className="ds-barcode-cell">
      <svg viewBox={`0 0 ${x + QUIET} 20`} className="ds-barcode-svg" preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Barcode ${code}`}>
        {rects.map((r, i) => (
          <rect key={i} x={r.x} y={0} width={r.w} height={20} fill="#0f172a" />
        ))}
      </svg>
      <span className="ds-barcode-txt">{code}</span>
    </div>
  )
}

// ============================================================================
// DOCK SHEET — Operator Loading Sequence & Pre-Placement Barcode Scan
// ============================================================================
export default function DockSheet({
  plan,
  onSelectUnit,
  selectedHuId,
  scannedIds,
  onToggleScan,
  onScanCode,
}) {
  const [mode, setMode] = useState('load')
  const [scanInput, setScanInput] = useState('')
  const [scanMsg, setScanMsg] = useState(null)

  const rows = mode === 'load' ? plan.loadSequence : plan.unloadSequence
  const scannedCount = rows.filter(p => scannedIds?.has(p.huId)).length

  const handleScanSubmit = (e) => {
    e.preventDefault()
    const code = scanInput.trim().toUpperCase()
    if (!code) return
    const ok = onScanCode ? onScanCode(code) : false
    if (ok) {
      setScanMsg({ tone: 'ok', text: `Verified & cleared for placement: ${code}` })
      setScanInput('')
    } else {
      setScanMsg({ tone: 'bad', text: `Barcode "${code}" not found in this load plan` })
    }
  }

  return (
    <div className="lp-panel">
      <div className="lp-panel-head">
        <div>
          <h4>{mode === 'load' ? 'Loading sequence & barcode scan' : 'Unloading sequence'}</h4>
          <p>
            {mode === 'load'
              ? 'Operator scans each trolley/bin/loose barcode before placing it at the assigned position.'
              : 'Reverse of the loading order. Drop 1 comes off first with no re-handling.'}
          </p>
        </div>
        <div className="chip-group">
          <button className={`filter-chip-compact ${mode === 'load' ? 'active' : ''}`} onClick={() => setMode('load')}>
            Load order
          </button>
          <button className={`filter-chip-compact ${mode === 'unload' ? 'active' : ''}`} onClick={() => setMode('unload')}>
            Unload order
          </button>
        </div>
      </div>

      <div className="ste-box ste-box-inline" style={{ marginBottom: 10 }}>
        <span><strong>Does:</strong> Guides the operator to load each item in order.</span>
        <span><strong>How:</strong> Scan each barcode before you put the item in its slot.</span>
        <span><strong>Solves:</strong> Stops wrong placement and missed units.</span>
      </div>

      {/* Operator Barcode Scanner Bar */}
      <form className="ds-scan-bar" onSubmit={handleScanSubmit}>
        <input
          className="ds-scan-input"
          placeholder="Scan barcode before placement (e.g. JBM-TR1500-01) and press Enter…"
          value={scanInput}
          onChange={e => setScanInput(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-sm">
          Verify Scan
        </button>
        <div className={`ds-scan-progress ${scannedCount === rows.length && rows.length > 0 ? 'done' : ''}`}>
          {scannedCount} / {rows.length} Scanned
        </div>
      </form>

      {scanMsg && (
        <div className={`ds-scan-msg ${scanMsg.tone}`}>{scanMsg.text}</div>
      )}

      <div className="compact-table-container">
        <table className="compact-enterprise-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Barcode</th>
              <th>Position</th>
              <th>Unit</th>
              <th>Mass</th>
              <th>Approach</th>
              <th>Scan Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(p => {
              const code = getUnitBarcode(p)
              const scanned = Boolean(scannedIds?.has(p.huId))
              return (
                <tr
                  key={p.huId}
                  className={`${selectedHuId === p.huId ? 'row-active' : ''} ${scanned ? 'row-scanned' : ''}`}
                  onClick={() => onSelectUnit(p.huId)}
                >
                  <td><span className="seq-badge">{mode === 'load' ? p.loadSeq : p.unloadSeq}</span></td>
                  <td><BarcodeMiniSvg code={code} /></td>
                  <td className="font-mono text-bold">{p.address}</td>
                  <td>
                    <div className="text-bold">{p.partName}</div>
                    <div className="lp-sub">{p.l}×{p.w}×{p.h} mm{p.rotated ? ' · rotated 90°' : ''}</div>
                  </td>
                  <td className="font-mono">{Math.round(p.grossKg)} kg</td>
                  <td className="lp-sub">{p.forkliftSide}</td>
                  <td onClick={e => e.stopPropagation()}>
                    {onToggleScan && (
                      <button
                        type="button"
                        className={`ds-scan-btn ${scanned ? 'scanned' : ''}`}
                        onClick={() => onToggleScan(p.huId)}
                      >
                        {scanned ? '✓ Scanned' : 'Scan'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
