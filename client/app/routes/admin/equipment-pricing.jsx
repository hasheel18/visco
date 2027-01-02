import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { StatusMessage } from "../../components/admin/feedback.jsx";
import RatesEditor from "../../components/admin/rates-editor.jsx";
import {
  getEquipment,
  getEquipmentPricing,
  putEquipmentPricing,
} from "../../lib/catalogue-client.js";
import {
  formatAmount,
  parsePositiveId,
  validateRates,
} from "../../lib/catalogue-helpers.js";

export function meta() {
  return [
    { title: "Visco — Equipment pricing" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function EquipmentPricing() {
  const { id: rawId } = useParams();
  const equipmentId = parsePositiveId(rawId);
  const [equipment, setEquipment] = useState(null);
  const [pricing, setPricing] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [formError, setFormError] = useState(null);

  async function load(id) {
    setLoading(true);
    setError(null);
    const [equipmentResult, pricingResult] = await Promise.all([
      getEquipment(id),
      getEquipmentPricing(id),
    ]);
    if (!equipmentResult.ok) {
      setError(equipmentResult.error);
    } else {
      setEquipment(equipmentResult.data);
    }
    if (!pricingResult.ok) {
      setError(pricingResult.error);
    } else {
      setPricing(pricingResult.data);
      setRows(
        (pricingResult.data?.rates ?? [])
          .filter((row) => row.active)
          .map(({ period, amount }) => ({ period, amount })),
      );
    }
    setLoading(false);
  }

  useEffect(() => {
    if (equipmentId === null) {
      setError("Invalid equipment identifier.");
      setLoading(false);
      return;
    }
    void load(equipmentId);
  }, [equipmentId]);

  async function handleSubmit(event) {
    event.preventDefault();
    const result = validateRates(rows);
    if (result.error) {
      setFormError(result.error);
      return;
    }
    setFormError(null);
    setBusy(true);
    setError(null);
    setSuccess(null);
    const response = await putEquipmentPricing(equipmentId, {
      rates: result.rates,
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setSuccess("Pricing saved.");
    await load(equipmentId);
  }

  const archived =
    equipment?.archivedAt !== null && equipment?.archivedAt !== undefined;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            Pricing{equipment ? ` — ${equipment.name}` : ""}
          </h1>
          <p className="text-sm text-slate-600">
            Saving rates enables rates mode. To switch to inquiry only, edit the
            equipment.
          </p>
        </div>
        <Link to="/admin/equipment" className="text-sm underline">
          Back to equipment
        </Link>
      </div>

      <StatusMessage tone="success">{success}</StatusMessage>
      <StatusMessage>{error}</StatusMessage>

      {loading ? (
        <p className="text-sm text-slate-600">Loading pricing…</p>
      ) : pricing === null ? (
        <p className="text-sm text-slate-600">Pricing could not be loaded.</p>
      ) : (
        <div className="space-y-5">
          <dl className="grid gap-2 rounded border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium text-slate-600">Pricing mode</dt>
              <dd>{pricing.pricingMode}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-600">Currency</dt>
              <dd>{pricing.currency}</dd>
            </div>
          </dl>

          {pricing.rates?.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-base font-medium">Stored rates</h2>
              <ul className="divide-y divide-slate-200 rounded border border-slate-200 bg-white text-sm">
                {pricing.rates.map((rate) => (
                  <li
                    key={rate.id}
                    className="flex items-center justify-between px-4 py-2"
                  >
                    <span className="capitalize">{rate.period}</span>
                    <span>
                      {formatAmount(rate.amount)}{" "}
                      {!rate.active && (
                        <span className="ml-1 text-xs text-slate-500">
                          (inactive)
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {archived ? (
            <p className="rounded border border-slate-300 bg-slate-100 p-3 text-sm text-slate-700">
              This equipment is archived; pricing is read-only.
            </p>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="space-y-4 rounded border border-slate-200 bg-white p-4"
            >
              <RatesEditor
                rows={rows}
                onChange={setRows}
                disabled={busy}
                error={formError}
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {busy ? "Saving…" : "Save pricing"}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
