// Apartment-mix rules in one place (UI, validation and tests all use these functions).
//
// Definition used everywhere (UI text, saved data, layout calculation):
//   a percentage is the share of the apartments ON EACH FLOOR that use that template; every floor is the same.
// Percentages are whole numbers between 0 and 100.

export const MIX_TOLERANCE = 1e-9; // floating-point slack when comparing the total with 100

export function clampPercentage(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 0;
  return Math.min(100, Math.max(0, number));
}

export function mixTotal(distribution) {
  return distribution.reduce((sum, d) => sum + d.percentage, 0);
}

/** { total, difference, valid, kind: "ok" | "under" | "over" | "empty", message } */
export function mixStatus(distribution) {
  if (distribution.length === 0) {
    return { total: 0, difference: 100, valid: false, kind: "empty", message: "Add at least one template" };
  }
  const total = mixTotal(distribution);
  const difference = 100 - total; // > 0: still to assign, < 0: too much
  if (Math.abs(difference) <= MIX_TOLERANCE) {
    return { total, difference: 0, valid: true, kind: "ok", message: "Total is 100%" };
  }
  if (difference > 0) {
    return { total, difference, valid: false, kind: "under", message: `${format(difference)}% remaining` };
  }
  return { total, difference, valid: false, kind: "over", message: `Total exceeds 100% by ${format(-difference)}%` };
}

const format = (n) => String(Math.round(n * 100) / 100);

/**
 * Editing one percentage.
 * - exactly two templates: the other one automatically becomes 100 - value
 * - any other count: ONLY the edited template changes (never rewrite values the user did not touch)
 */
export function setPercentage(distribution, templateId, value) {
  const next = clampPercentage(value);
  if (distribution.length === 2) {
    return distribution.map((d) => ({ ...d, percentage: d.templateId === templateId ? next : 100 - next }));
  }
  return distribution.map((d) => (d.templateId === templateId ? { ...d, percentage: next } : d));
}

export function addTemplate(distribution, templateId) {
  if (distribution.some((d) => d.templateId === templateId)) return distribution;
  return [...distribution, { templateId, percentage: 0 }];
}

/** Removing never redistributes silently, except that a lone remaining template can only be 100%. */
/** One template of the mix swapped for another (same percentage). A template already in the mix cannot be chosen twice. */
export function replaceTemplate(distribution, oldId, newId) {
  if (oldId === newId || distribution.some((d) => d.templateId === newId)) return distribution;
  return distribution.map((d) => (d.templateId === oldId ? { templateId: newId, percentage: d.percentage } : d));
}

export function removeTemplate(distribution, templateId) {
  const rest = distribution.filter((d) => d.templateId !== templateId);
  if (rest.length === 1) return [{ ...rest[0], percentage: 100 }];
  return rest;
}
