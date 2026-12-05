// ============================================================================
// JBM LoadIQ — LANE-BASED ROI MODEL
// ----------------------------------------------------------------------------
// Every rupee comes from an input the user can defend: lane volumes, freight
// contract terms, measured fill rates, and incident history. No floors, no
// clamps. A lane on a fixed monthly contract saves nothing per trip avoided
// until the contract is renegotiated, so it contributes zero here.
//
//   trips saved / yr = trips/day × days × (1 − manualFill / plannedFill)
//     (same goods need fewer trucks when each truck carries more)
// ============================================================================

export const OPERATING_DAYS = 310

// Placeholder J2 lane mix adding up to the BRD's 76 outbound trucks/day.
// Rates and contract types must be replaced with JBM transport data.
export const DEFAULT_LANES = [
  { id: 'L1', name: 'J2 → Tata Sanand (FTL)', tripsPerDay: 2, costPerTripInr: 85000, billing: 'per-trip' },
  { id: 'L2', name: 'J2 → Tata Pune (FTL)', tripsPerDay: 2, costPerTripInr: 70000, billing: 'per-trip' },
  { id: 'L3', name: 'J2 → Honda Tapukara', tripsPerDay: 4, costPerTripInr: 9500, billing: 'per-trip' },
  { id: 'L4', name: 'J2 → Maruti Manesar (milk-run)', tripsPerDay: 30, costPerTripInr: 4500, billing: 'fixed-monthly' },
  { id: 'L5', name: 'J2 → Maruti Gurgaon (milk-run)', tripsPerDay: 8, costPerTripInr: 3800, billing: 'fixed-monthly' },
  { id: 'L6', name: 'J2 → J1 / J3 inter-plant', tripsPerDay: 30, costPerTripInr: 3000, billing: 'fixed-monthly' },
]

export function computeRoi({
  lanes = [],
  manualFillPct,
  plannedFillPct,
  incidentsAvoidedPerYear = 0,
  costPerIncidentInr = 0,
  damageBaselineInr = 0,
  damageReductionPct = 0,
  annualRunCostInr = 0,
  oneTimeCostInr = 0,
  operatingDays = OPERATING_DAYS,
}) {
  const manual = Number(manualFillPct) || 0
  const planned = Number(plannedFillPct) || 0
  // Fraction of trucks no longer needed for the same goods; zero if the plan is not better.
  const tripReduction = manual > 0 && planned > manual ? 1 - manual / planned : 0

  const laneRows = lanes.map(l => {
    const tripsPerYear = (Number(l.tripsPerDay) || 0) * operatingDays
    const tripsSaved = l.billing === 'per-trip' ? tripsPerYear * tripReduction : 0
    return {
      ...l,
      tripsPerYear,
      tripsSaved: Math.round(tripsSaved),
      savingsInr: Math.round(tripsSaved * (Number(l.costPerTripInr) || 0)),
    }
  })

  const freightInr = laneRows.reduce((s, l) => s + l.savingsInr, 0)
  const incidentsInr = Math.round((Number(incidentsAvoidedPerYear) || 0) * (Number(costPerIncidentInr) || 0))
  const damageInr = Math.round((Number(damageBaselineInr) || 0) * (Number(damageReductionPct) || 0) / 100)
  const grossInr = freightInr + incidentsInr + damageInr
  const netInr = grossInr - (Number(annualRunCostInr) || 0)
  const monthlyNet = netInr / 12
  const paybackMonths = monthlyNet > 0 ? (Number(oneTimeCostInr) || 0) / monthlyNet : null

  return {
    tripReductionPct: tripReduction * 100,
    lanes: laneRows,
    freightInr,
    incidentsInr,
    damageInr,
    grossInr,
    netInr,
    paybackMonths,
  }
}
