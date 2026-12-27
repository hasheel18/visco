import { ValidationError, requireObject } from "./catalogue.js";

export const pricingPeriods = Object.freeze([
  "hourly",
  "daily",
  "weekly",
  "monthly",
]);

const allowedPeriods = new Set(pricingPeriods);
const amountPattern = /^\d{1,10}(?:\.\d{1,2})?$/;
const maxRates = pricingPeriods.length;

export function canonicalizeAmount(value) {
  if (typeof value !== "string" || !amountPattern.test(value)) {
    throw new ValidationError("Pricing amount is invalid.");
  }
  if (!/[1-9]/.test(value)) {
    throw new ValidationError("Pricing amount must be positive.");
  }
  const [whole, fraction = ""] = value.split(".");
  const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
  return `${trimmedWhole}.${fraction.padEnd(2, "0")}`;
}

export function validatePricingPeriod(value) {
  if (typeof value !== "string" || !allowedPeriods.has(value)) {
    throw new ValidationError("Pricing period is invalid.");
  }
  return value;
}

export function validateRatesArray(rates) {
  if (!Array.isArray(rates) || rates.length < 1 || rates.length > maxRates) {
    throw new ValidationError("At least one active rate is required.");
  }
  const seen = new Set();
  const parsed = rates.map((item) => {
    requireObject(item, ["period", "amount"]);
    const period = validatePricingPeriod(item.period);
    if (seen.has(period)) {
      throw new ValidationError("Pricing periods must be distinct.");
    }
    seen.add(period);
    return Object.freeze({ period, amount: canonicalizeAmount(item.amount) });
  });
  parsed.sort(
    (a, b) =>
      pricingPeriods.indexOf(a.period) - pricingPeriods.indexOf(b.period),
  );
  return Object.freeze(parsed);
}

export function validatePricingPut(body) {
  const value = requireObject(body, ["rates"]);
  return Object.freeze({ rates: validateRatesArray(value.rates) });
}
