import { pricingPeriods } from "../../lib/catalogue-helpers.js";
import { StatusMessage } from "./feedback.jsx";

export default function RatesEditor({
  rows,
  onChange,
  disabled = false,
  error = null,
}) {
  function updateRow(index, field, value) {
    const next = rows.map((row, current) =>
      current === index ? { ...row, [field]: value } : row,
    );
    onChange(next);
  }

  function addRow() {
    const used = new Set(rows.map((row) => row.period));
    const nextPeriod =
      pricingPeriods.find((period) => !used.has(period)) ?? pricingPeriods[0];
    onChange([...rows, { period: nextPeriod, amount: "" }]);
  }

  function removeRow(index) {
    onChange(rows.filter((_, current) => current !== index));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">Rates (LKR)</span>
        {rows.length < pricingPeriods.length && (
          <button
            type="button"
            onClick={addRow}
            disabled={disabled}
            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60"
          >
            Add rate
          </button>
        )}
      </div>
      {rows.length === 0 && (
        <p className="text-sm text-slate-600">
          No active rates. Add a rate to enable paid pricing.
        </p>
      )}
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <label className="space-y-1 text-xs">
            <span>Period</span>
            <select
              aria-label={`Rate ${index + 1} period`}
              value={row.period}
              disabled={disabled}
              onChange={(event) =>
                updateRow(index, "period", event.target.value)
              }
              className="block rounded border border-slate-300 px-2 py-1 text-sm"
            >
              <option value="">Select period</option>
              {pricingPeriods.map((period) => (
                <option key={period} value={period}>
                  {period}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span>Amount</span>
            <input
              aria-label={`Rate ${index + 1} amount`}
              type="text"
              inputMode="decimal"
              value={row.amount}
              disabled={disabled}
              onChange={(event) =>
                updateRow(index, "amount", event.target.value)
              }
              placeholder="1500.00"
              className="block w-36 rounded border border-slate-300 px-2 py-1 text-sm"
            />
          </label>
          <button
            type="button"
            onClick={() => removeRow(index)}
            disabled={disabled}
            className="mt-4 rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-60"
          >
            Remove
          </button>
        </div>
      ))}
      <StatusMessage>{error}</StatusMessage>
    </div>
  );
}
