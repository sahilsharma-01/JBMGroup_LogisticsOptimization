import { encodeCode128 } from '../data/code128'

export function Barcode({ code, height = 40 }) {
  const QUIET = 10 // Code 128 needs ≥10 modules of quiet zone each side
  const bars = encodeCode128(code)
  const rects = []
  let x = QUIET
  bars.forEach((w, i) => {
    if (i % 2 === 0) rects.push({ x, w })
    x += w
  })
  return (
    <svg viewBox={`0 0 ${x + QUIET} ${height}`} className="lbl-barcode" shapeRendering="crispEdges" role="img" aria-label={`Barcode ${code}`}>
      {rects.map((r, i) => <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="#000" />)}
    </svg>
  )
}

/**
 * Only the labels a truck actually needs: one per stack, plus loose units with
 * no permanent asset tag. Tagged trolleys and stillages need no paper at all.
 */
export function labelsNeeded(plan) {
  const seen = new Set()
  const out = []
  plan.units.forEach(u => {
    if (u.stackLabel) {
      if (seen.has(u.stackLabel)) return
      seen.add(u.stackLabel)
      const count = plan.units.filter(x => x.stackLabel === u.stackLabel).length
      out.push({ code: u.stackLabel, title: `${u.partNo || u.assetType} · stack of ${count}`, where: u.address })
    } else if (!u.assetType) {
      out.push({ code: u.label, title: `${u.partNo} · #${u.seq}`, where: u.address })
    }
  })
  return out
}

export default function LabelSheet({ plan }) {
  const labels = labelsNeeded(plan)
  return (
    <section className="label-sheet" aria-label="Labels to print">
      <h3>{plan.truckReg || plan.id} · {labels.length} label(s)</h3>
      {labels.length === 0 && <p>No labels needed: every unit carries a permanent asset tag.</p>}
      <div className="lbl-grid">
        {labels.map(l => (
          <div key={l.code} className="lbl">
            <strong>{l.title}</strong>
            <Barcode code={l.code} />
            <span className="lbl-code">{l.code}</span>
            <small>{l.where}</small>
          </div>
        ))}
      </div>
    </section>
  )
}
