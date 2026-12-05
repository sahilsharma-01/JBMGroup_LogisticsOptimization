// ============================================================================
// LOAD UNIT MASTERS — Trolley (Master), Bins, and Loose Cargo Presets
// ----------------------------------------------------------------------------
// Centralises the three cargo input modes:
//   1. Trolley (backed by a persistent Trolley Master list)
//   2. Bins (standard returnable bins & crates + custom)
//   3. Loose (free-form dimensions, stackable or floor-only)
// ============================================================================

const TROLLEY_STORE_KEY = 'jbm.loadiq.trolleyMaster.v1';

export const DEFAULT_TROLLEY_MASTER = [
  {
    id: 'TR-1800',
    name: 'Panel Trolley (TR-1800)',
    lengthMm: 1800,
    widthMm: 1200,
    heightMm: 1400,
    tareKg: 85,
    defaultCargoKg: 240,
    maxStackTiers: 1,
    topLoadCapacityKg: 0,
    rotatableYaw: false,
    packaging: 'Panel Trolley (TR-1800)',
  },
  {
    id: 'TR-1500',
    name: 'BIW Subframe Trolley (TR-1500)',
    lengthMm: 1500,
    widthMm: 1000,
    heightMm: 1200,
    tareKg: 72,
    defaultCargoKg: 320,
    maxStackTiers: 1,
    topLoadCapacityKg: 0,
    rotatableYaw: true,
    packaging: 'Panel Trolley (TR-1800)',
  },
  {
    id: 'TR-1200',
    name: 'Compact Component Trolley (TR-1200)',
    lengthMm: 1200,
    widthMm: 900,
    heightMm: 1100,
    tareKg: 54,
    defaultCargoKg: 180,
    maxStackTiers: 1,
    topLoadCapacityKg: 0,
    rotatableYaw: true,
    packaging: 'Panel Trolley (TR-1800)',
  },
  {
    id: 'ST-1200',
    name: 'Heavy Steel Stillage (ST-1200)',
    lengthMm: 1200,
    widthMm: 1000,
    heightMm: 950,
    tareKg: 68,
    defaultCargoKg: 420,
    maxStackTiers: 2,
    topLoadCapacityKg: 1500,
    rotatableYaw: true,
    packaging: 'Steel Stillage (ST-1200)',
  },
];

export const BIN_PRESETS = [
  {
    id: 'KLT-4314',
    name: 'Euro KLT Stacking Bin (600×400×280)',
    lengthMm: 600,
    widthMm: 400,
    heightMm: 280,
    tareKg: 2.8,
    defaultCargoKg: 18,
    maxStackTiers: 6,
    topLoadCapacityKg: 60,
    rotatableYaw: true,
    packaging: 'Euro KLT Stacking Bins (KLT-4314)',
  },
  {
    id: 'FLC-1140',
    name: 'Foldable Plastic FLC (1200×1000×975)',
    lengthMm: 1200,
    widthMm: 1000,
    heightMm: 975,
    tareKg: 42,
    defaultCargoKg: 280,
    maxStackTiers: 3,
    topLoadCapacityKg: 800,
    rotatableYaw: true,
    packaging: 'Foldable Plastic FLC (FLC-1140)',
  },
  {
    id: 'EV-CRATE',
    name: 'ESD Component Crate (1200×800×750)',
    lengthMm: 1200,
    widthMm: 800,
    heightMm: 750,
    tareKg: 38,
    defaultCargoKg: 210,
    maxStackTiers: 2,
    topLoadCapacityKg: 450,
    rotatableYaw: true,
    packaging: 'ESD Anti-Static Crate (EV-CRATE)',
  },
];

export function loadTrolleyMaster() {
  try {
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(TROLLEY_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* ignore storage errors */ }
  return DEFAULT_TROLLEY_MASTER;
}

export function saveTrolleyMaster(list) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TROLLEY_STORE_KEY, JSON.stringify(list));
    }
  } catch { /* ignore storage errors */ }
}


/**
 * Computes suspension pitch & roll tilt from a solved weight distribution.
 * Negative pitchDeg = rear sags down (rear-heavy); positive = nose dips.
 */
export function computeTruckTilt(dist) {
  if (!dist) {
    return { pitchDeg: 0, rollDeg: 0, isTilted: false, pitchLabel: 'Level' };
  }
  const cogPct = dist.cogFractionPct ?? 50;
  const pitchDeg = Number(((50 - cogPct) * 0.14).toFixed(1));
  const rollDeg = Number((((dist.cogLateralMm ?? 0) / 1000) * 3.2).toFixed(1));
  const isTilted =
    Math.abs(pitchDeg) >= 1.0
    || Math.abs(rollDeg) >= 0.8
    || dist.cogInWindow === false
    || dist.lateralBalanced === false;
  const pitchLabel = Math.abs(pitchDeg) < 0.6
    ? 'Level (0°)'
    : pitchDeg < 0
      ? `${Math.abs(pitchDeg).toFixed(1)}° Rear Sag`
      : `${pitchDeg.toFixed(1)}° Nose Dip`;
  return { pitchDeg, rollDeg, isTilted, pitchLabel };
}
