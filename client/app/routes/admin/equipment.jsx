import { useEffect, useState } from "react";
import { Link } from "react-router";

import { StatusMessage } from "../../components/admin/feedback.jsx";
import RatesEditor from "../../components/admin/rates-editor.jsx";
import {
  archiveEquipment,
  createEquipment,
  listCategories,
  listEquipment,
  patchEquipment,
} from "../../lib/catalogue-client.js";
import {
  validateName,
  validateOptionalSlug,
  validateRates,
} from "../../lib/catalogue-helpers.js";

export function meta() {
  return [
    { title: "Visco — Equipment" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const emptyForm = {
  categoryId: "",
  name: "",
  slug: "",
  description: "",
  trackingMode: "individual",
  pricingMode: "inquiry_only",
  rates: [],
};

function buildCreatePayload(form, rates) {
  const payload = {
    categoryId: Number(form.categoryId),
    name: form.name.trim(),
    trackingMode: form.trackingMode,
    pricingMode: form.pricingMode,
  };
  if (form.slug.trim() !== "") {
    payload.slug = form.slug.trim().toLowerCase();
  }
  if (form.description.trim() !== "") {
    payload.description = form.description.trim();
  }
  if (form.pricingMode === "rates") {
    payload.rates = rates;
  }
  return payload;
}

function buildPatchPayload(form, original) {
  const payload = {};
  if (Number(form.categoryId) !== Number(original.categoryId)) {
    payload.categoryId = Number(form.categoryId);
  }
  if (form.name.trim() !== original.name) {
    payload.name = form.name.trim();
  }
  if (form.slug.trim() !== original.slug) {
    payload.slug = form.slug.trim().toLowerCase();
  }
  const description =
    form.description.trim() === "" ? null : form.description.trim();
  if (description !== (original.description ?? null)) {
    payload.description = description;
  }
  if (form.trackingMode !== original.trackingMode) {
    payload.trackingMode = form.trackingMode;
  }
  if (form.pricingMode !== original.pricingMode) {
    payload.pricingMode = form.pricingMode;
  }
  return payload;
}

function validateForm(form) {
  if (!/^\d+$/.test(String(form.categoryId))) {
    return "Select an active category.";
  }
  const nameError = validateName(form.name, 200, "Equipment name");
  if (nameError) return nameError;
  const slugError = validateOptionalSlug(form.slug);
  if (slugError) return slugError;
  if (form.pricingMode === "rates") {
    const { error } = validateRates(form.rates);
    if (error) return error;
  }
  return null;
}

export default function Equipment() {
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState(null);
  const [editingRatesCapable, setEditingRatesCapable] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState(null);

  async function loadData(query = {}) {
    setLoading(true);
    setError(null);
    const [categoryResult, equipmentResult] = await Promise.all([
      listCategories(),
      listEquipment({
        pageSize: "20",
        page: String(query.page ?? 1),
        ...query,
      }),
    ]);
    if (categoryResult.ok) {
      setCategories(categoryResult.data?.items ?? []);
    } else {
      setError(categoryResult.error);
    }
    if (equipmentResult.ok) {
      setItems(equipmentResult.data?.items ?? []);
      setTotal(equipmentResult.data?.total ?? 0);
    } else {
      setError(equipmentResult.error);
    }
    setLoading(false);
  }

  useEffect(() => {
    const query = {
      page: String(page),
      pageSize: "20",
      ...(includeArchived ? { includeArchived: "true" } : {}),
      ...(categoryFilter !== "" ? { categoryId: categoryFilter } : {}),
      ...(activeQuery !== "" ? { q: activeQuery } : {}),
    };
    void loadData(query);
  }, [includeArchived, categoryFilter, activeQuery, page]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function resetForm() {
    setEditingId(null);
    setEditingRatesCapable(false);
    setForm(emptyForm);
    setFormError(null);
  }

  function startEdit(row) {
    setEditingId(row.id);
    setEditingRatesCapable(row.pricingMode === "rates");
    setForm({
      categoryId: String(row.categoryId),
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      trackingMode: row.trackingMode,
      pricingMode: row.pricingMode,
      rates: [],
    });
    setFormError(null);
    setError(null);
    setSuccess(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const validationError = validateForm(form);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);
    setBusy(true);
    setError(null);
    setSuccess(null);
    let result;
    if (editingId === null) {
      const { rates } = validateRates(form.rates);
      result = await createEquipment(buildCreatePayload(form, rates));
    } else {
      const original = items.find((row) => row.id === editingId);
      if (!original) {
        setError("Selected equipment is no longer in the current listing.");
        return;
      }
      const payload = buildPatchPayload(form, original);
      if (Object.keys(payload).length === 0) {
        setBusy(false);
        setFormError("Change at least one field before saving.");
        return;
      }
      result = await patchEquipment(editingId, payload);
    }
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSuccess(
      editingId === null ? "Equipment created." : "Equipment updated.",
    );
    resetForm();
    await loadData({
      page: String(page),
      pageSize: "20",
      ...(includeArchived ? { includeArchived: "true" } : {}),
      ...(categoryFilter !== "" ? { categoryId: categoryFilter } : {}),
      ...(activeQuery !== "" ? { q: activeQuery } : {}),
    });
  }

  async function handleArchive(row) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await archiveEquipment(row.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSuccess(`Archived ${row.name}.`);
    if (editingId === row.id) {
      resetForm();
    }
    await loadData({
      page: String(page),
      pageSize: "20",
      ...(includeArchived ? { includeArchived: "true" } : {}),
      ...(categoryFilter !== "" ? { categoryId: categoryFilter } : {}),
      ...(activeQuery !== "" ? { q: activeQuery } : {}),
    });
  }

  const categoryName = (id) =>
    categories.find((row) => row.id === id)?.name ?? `#${id}`;

  return (
    <section className="space-y-6">
      <div className="space-y-3 rounded border border-slate-200 bg-white p-4">
        <h1 className="text-2xl font-semibold">Equipment</h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setActiveQuery(search.trim());
          }}
          className="flex flex-wrap items-end gap-3 text-sm"
        >
          <label className="space-y-1">
            <span>Search</span>
            <input
              name="q"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name or slug"
              className="block rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="space-y-1">
            <span>Filter by category</span>
            <select
              name="categoryFilter"
              value={categoryFilter}
              onChange={(event) => {
                setPage(1);
                setCategoryFilter(event.target.value);
              }}
              className="block rounded border border-slate-300 px-3 py-2"
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => {
                setPage(1);
                setIncludeArchived(event.target.checked);
              }}
            />
            Include archived
          </label>
          <button
            type="submit"
            className="rounded border border-slate-300 px-4 py-2 hover:bg-slate-100"
          >
            Apply filters
          </button>
        </form>
      </div>

      <StatusMessage tone="success">{success}</StatusMessage>
      <StatusMessage>{error}</StatusMessage>

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded border border-slate-200 bg-white p-4"
      >
        <h2 className="text-lg font-medium">
          {editingId === null
            ? "Create equipment"
            : `Edit equipment #${editingId}`}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span>Category</span>
            <select
              name="categoryId"
              value={form.categoryId}
              disabled={busy}
              onChange={(event) => updateForm("categoryId", event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            >
              <option value="">Select category</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>Name</span>
            <input
              name="name"
              value={form.name}
              disabled={busy}
              onChange={(event) => updateForm("name", event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>Slug (optional)</span>
            <input
              name="slug"
              value={form.slug}
              disabled={busy}
              onChange={(event) => updateForm("slug", event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>Tracking mode</span>
            <select
              name="trackingMode"
              value={form.trackingMode}
              disabled={busy}
              onChange={(event) =>
                updateForm("trackingMode", event.target.value)
              }
              className="w-full rounded border border-slate-300 px-3 py-2"
            >
              <option value="individual">Individual</option>
              <option value="bulk">Bulk</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>Pricing mode</span>
            <select
              name="pricingMode"
              value={form.pricingMode}
              disabled={busy}
              onChange={(event) =>
                updateForm("pricingMode", event.target.value)
              }
              className="w-full rounded border border-slate-300 px-3 py-2"
            >
              <option value="inquiry_only">Inquiry only</option>
              {editingId === null || editingRatesCapable ? (
                <option value="rates">Rates</option>
              ) : null}
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span>Description (optional)</span>
          <textarea
            name="description"
            value={form.description}
            disabled={busy}
            onChange={(event) => updateForm("description", event.target.value)}
            className="w-full rounded border border-slate-300 px-3 py-2"
          />
        </label>
        {editingId === null && form.pricingMode === "rates" && (
          <RatesEditor
            rows={form.rates}
            onChange={(rates) => updateForm("rates", rates)}
            disabled={busy}
          />
        )}
        {editingId !== null && form.pricingMode === "inquiry_only" && (
          <p className="text-xs text-slate-600">
            To enable rates for this listing, use its Pricing screen. Switching
            to inquiry only here deactivates existing rates.
          </p>
        )}
        <StatusMessage>{formError}</StatusMessage>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {busy
              ? "Saving…"
              : editingId === null
                ? "Create equipment"
                : "Save changes"}
          </button>
          {editingId !== null && (
            <button
              type="button"
              onClick={resetForm}
              disabled={busy}
              className="rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100"
            >
              Cancel edit
            </button>
          )}
        </div>
      </form>

      {loading ? (
        <p className="text-sm text-slate-600">Loading equipment…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-600">No equipment found.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">{total} matching listings</p>
          <ul className="divide-y divide-slate-200 rounded border border-slate-200 bg-white">
            {items.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <div>
                  <span className="font-medium">{row.name}</span>
                  <span className="ml-2 text-slate-500">/{row.slug}</span>
                  <span className="ml-2 text-xs text-slate-600">
                    {categoryName(row.categoryId)} · {row.trackingMode} ·{" "}
                    {row.pricingMode}
                  </span>
                  {row.archivedAt !== null && (
                    <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs">
                      Archived
                    </span>
                  )}
                </div>
                {row.archivedAt === null && (
                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/admin/equipment/${row.id}/pricing`}
                      className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                    >
                      Pricing
                    </Link>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => startEdit(row)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleArchive(row)}
                      className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                    >
                      Archive
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {total > 20 && (
            <div className="flex items-center gap-2 text-sm">
              <button
                type="button"
                disabled={busy || page <= 1}
                onClick={() => setPage((current) => current - 1)}
                className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50"
              >
                Previous
              </button>
              <span>Page {page}</span>
              <button
                type="button"
                disabled={busy || page * 20 >= total}
                onClick={() => setPage((current) => current + 1)}
                className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
