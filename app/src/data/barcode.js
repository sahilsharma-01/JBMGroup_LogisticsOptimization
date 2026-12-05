import * as THREE from 'three'

export { getUnitBarcode } from './labels'

/**
 * Bar/space module widths (bar first) for a scanner-readable Code 128-B symbol.
 */
import { encodeCode128 } from './code128'
export const encodeBarcodePattern = encodeCode128

const textureCache = new Map()

/**
 * Builds (and caches) a crisp 3D sticker CanvasTexture with barcode + code.
 */
export function getBarcodeTexture(code, scanned = false) {
  const key = `${code}:${scanned ? '1' : '0'}`
  if (textureCache.has(key)) return textureCache.get(key)

  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 112
  const ctx = canvas.getContext('2d')

  // White sticker background with border
  ctx.fillStyle = scanned ? '#ecfdf5' : '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = scanned ? '#16a34a' : '#0f172a'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6)

  // Draw 1D barcode bars
  const pattern = encodeBarcodePattern(code)
  const totalUnits = pattern.reduce((s, w) => s + w, 0)
  const marginX = 16
  const usableW = canvas.width - marginX * 2
  const unitW = usableW / totalUnits

  let x = marginX
  pattern.forEach((w, idx) => {
    if (idx % 2 === 0) {
      ctx.fillStyle = '#0f172a'
      ctx.fillRect(x, 12, Math.max(1, w * unitW), 56)
    }
    x += w * unitW
  })

  // Human-readable code
  ctx.fillStyle = '#0f172a'
  ctx.font = '700 20px "Courier New", monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(code, canvas.width / 2, 88)

  if (scanned) {
    ctx.fillStyle = '#16a34a'
    ctx.font = '800 15px Inter, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText('✓ SCANNED', canvas.width - 12, 22)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 4
  textureCache.set(key, tex)
  return tex
}

