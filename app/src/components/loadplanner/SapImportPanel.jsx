import { useState } from 'react'
import { parseSapDeliveries } from '../../data/sapImport'
import { loadTrolleyMaster, BIN_PRESETS } from '../../data/unitMasters'

export const packagingMasters = () => [
  ...loadTrolleyMaster().map(m => ({ ...m, mode: 'trolley' })),
  ...BIN_PRESETS.map(m => ({ ...m, mode: 'bins' })),
]

// Loads SAP outbound delivery items (VL06O export) as cargo lines.
export default function SapImportPanel({ customEntries, onChangeCustomEntries }) {
  const [result, setResult] = useState(null)

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const r = parseSapDeliveries(await file.text(), packagingMasters())
    // Re-importing the same delivery replaces its lines instead of doubling them.
    const ids = new Set(r.entries.map(x => x.id))
    if (r.entries.length) onChangeCustomEntries([...customEntries.filter(x => !ids.has(x.id)), ...r.entries])
    setResult({ ...r, file: file.name })
  }

  const defaulted = result?.entries.filter(x => x.weightSource !== 'sap').length || 0

  return (
    <div className="sap-import">
      <label className="btn btn-secondary btn-sm sap-import-btn">
        Import SAP deliveries (CSV)
        <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={onFile} className="visually-hidden" />
      </label>
      <span className="sap-import-hint">VL06O item list: Delivery, Material, Qty, Packaging (+ Pcs/Pack, Net weight)</span>
      {result && (
        <div className={`sap-import-result ${result.errors.length ? 'warn' : 'ok'}`} role="status">
          <strong>{result.file}:</strong> {result.entries.length} line(s) from {result.deliveries.length} deliver{result.deliveries.length === 1 ? 'y' : 'ies'}.
          {defaulted > 0 && <div>{defaulted} line(s) have no SAP weight and use the master default weight.</div>}
          {result.errors.length > 0 && (
            <ul>{result.errors.slice(0, 6).map(err => <li key={err}>{err}</li>)}
              {result.errors.length > 6 && <li>…and {result.errors.length - 6} more</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
