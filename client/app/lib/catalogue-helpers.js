export const pricingPeriods = Object.freeze([
  "hourly",
  "daily",
  "weekly",
  "monthly",
]);

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const amountPattern = /^\d{1,10}(?:\.\d{1,2})?$/;

export function parsePositiveId(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function validateName(value, maxLength, label = "Name") {
  const text = String(value ?? "").trim();
  if (text.length === 0 || text.length > maxLength) {
    return `${label} must be 1–${maxLength} characters.`;
  }
  const hasControl = [...text].some((char) => {
    const code = char.charCodeAt(0);
    return code === 0x7f || code < 0x20;
  });
  if (hasControl) {
    return `${label} must not contain control characters.`;
  }
  return null;
}

export function validateOptionalSlug(value) {
  const text = String(value ?? "").trim();
  if (text.length === 0) {
    return null;
  }
  return slugPattern.test(text)
    ? null
    : "Slug must use lowercase letters, numbers and single hyphens.";
}

export function canonicalizeAmount(value) {
  const text = String(value ?? "").trim();
  if (!amountPattern.test(text) || !/[1-9]/.test(text)) {
    return null;
  }
  const [whole, fraction = ""] = text.split(".");
  return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
}

export function validateRates(rows) {
  const activeRows = rows.filter(
    (row) =>
      String(row.period ?? "").trim() !== "" ||
      String(row.amount ?? "").trim() !== "",
  );
  if (activeRows.length === 0) {
    return { error: "Add at least one active rate.", rates: [] };
  }
  if (activeRows.length > pricingPeriods.length) {
    return { error: "At most four rates are allowed.", rates: [] };
  }
  const seen = new Set();
  const rates = [];
  for (const row of activeRows) {
    const period = String(row.period ?? "").trim();
    if (!pricingPeriods.includes(period)) {
      return { error: "Select a valid rate period.", rates: [] };
    }
    if (seen.has(period)) {
      return { error: "Each rate period must be distinct.", rates: [] };
    }
    seen.add(period);
    const amount = canonicalizeAmount(row.amount);
    if (amount === null) {
      return {
        error:
          "Amounts must be positive decimal strings with at most two fractional digits.",
        rates: [],
      };
    }
    rates.push({ period, amount });
  }
  rates.sort(
    (a, b) =>
      pricingPeriods.indexOf(a.period) - pricingPeriods.indexOf(b.period),
  );
  return { error: null, rates };
}

export function formatAmount(amount) {
  const canonical = canonicalizeAmount(amount);
  return canonical === null ? String(amount ?? "—") : `LKR ${canonical}`;
}
