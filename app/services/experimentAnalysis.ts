export type ExperimentVariantCount = { variant: string; exposedUsers: number; primaryConversions: number };

export function wilsonInterval(conversions: number, users: number, z = 1.96) {
  if (!users) return { low: 0, high: 0 };
  const rate = conversions / users;
  const denominator = 1 + (z * z) / users;
  const center = (rate + (z * z) / (2 * users)) / denominator;
  const margin = (z * Math.sqrt((rate * (1 - rate)) / users + (z * z) / (4 * users * users))) / denominator;
  return { low: Math.max(0, center - margin), high: Math.min(1, center + margin) };
}

export function summarizeExperimentCounts(rows: ExperimentVariantCount[], controlVariant = "control") {
  const control = rows.find((row) => row.variant === controlVariant);
  const controlRate = control?.exposedUsers ? control.primaryConversions / control.exposedUsers : 0;
  return rows.map((row) => {
    const conversionRate = row.exposedUsers ? row.primaryConversions / row.exposedUsers : 0;
    return {
      ...row,
      conversionRate,
      confidenceInterval95: wilsonInterval(row.primaryConversions, row.exposedUsers),
      absoluteDifferenceFromControl: conversionRate - controlRate,
      relativeLiftFromControl: controlRate > 0 ? (conversionRate - controlRate) / controlRate : null,
    };
  });
}

