import { useEffect, useState } from "react";

import { StatusMessage } from "../../components/admin/feedback.jsx";
import {
  archiveCategory,
  createCategory,
  listCategories,
  patchCategory,
  reorderCategories,
} from "../../lib/catalogue-client.js";
import {
  validateName,
  validateOptionalSlug,
} from "../../lib/catalogue-helpers.js";

export function meta() {
  return [
    { title: "Visco — Categories" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const emptyForm = {
  name: "",
  slug: "",
  description: "",
  parentId: "",
  displayOrder: "",
};

function sortRows(rows) {
  return [...rows].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.id - b.id,
  );
}

function buildPayload(form, { editing = false } = {}) {
  const payload = { name: form.name.trim() };
  if (form.slug.trim() !== "") {
    payload.slug = form.slug.trim().toLowerCase();
  }
  if (editing) {
    payload.description =
      form.description.trim() === "" ? null : form.description.trim();
  } else if (form.description.trim() !== "") {
    payload.description = form.description.trim();
  }
  if (form.parentId !== "") {
    payload.parentId = Number(form.parentId);
  }
  if (form.displayOrder.trim() !== "") {
    payload.displayOrder = Number(form.displayOrder);
  }
  return payload;
}

function validateForm(form) {
  const nameError = validateName(form.name, 150, "Category name");
  if (nameError) return nameError;
  const slugError = validateOptionalSlug(form.slug);
  if (slugError) return slugError;
  if (form.displayOrder.trim() !== "") {
    const value = form.displayOrder.trim();
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      return "Display order must be a non-negative integer.";
    }
  }
  return null;
}

export default function Categories() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState(null);

  async function load(showArchived) {
    setLoading(true);
    setError(null);
    const result = await listCategories(
      showArchived ? { includeArchived: "true" } : undefined,
    );
    if (result.ok) {
      setCategories(result.data?.items ?? []);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }

  useEffect(() => {
    void load(includeArchived);
  }, [includeArchived]);

  const active = sortRows(categories.filter((row) => row.archivedAt === null));
  const topLevel = active.filter((row) => row.parentId === null);
  const parentOptions = topLevel;
  const groups = [
    { parentId: null, label: "Top-level categories", rows: topLevel },
    ...parentOptions.map((parent) => ({
      parentId: parent.id,
      label: `Subcategories of ${parent.name}`,
      rows: active.filter((row) => row.parentId === parent.id),
    })),
  ];

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function startEdit(row) {
    setEditingId(row.id);
    setForm({
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      parentId: row.parentId === null ? "" : String(row.parentId),
      displayOrder: String(row.displayOrder),
    });
    setFormError(null);
    setError(null);
    setSuccess(null);
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm);
    setFormError(null);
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
    const payload = buildPayload(form, { editing: editingId !== null });
    const result =
      editingId === null
        ? await createCategory(payload)
        : await patchCategory(editingId, payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSuccess(editingId === null ? "Category created." : "Category updated.");
    resetForm();
    await load(includeArchived);
  }

  async function move(groupParentId, orderedRows, index, direction) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= orderedRows.length) {
      return;
    }
    const ids = orderedRows.map((row) => row.id);
    [ids[index], ids[nextIndex]] = [ids[nextIndex], ids[index]];
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await reorderCategories({
      parentId: groupParentId,
      orderedIds: ids,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSuccess("Category order updated.");
    await load(includeArchived);
  }

  async function handleArchive(row) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await archiveCategory(row.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSuccess(`Archived ${row.name}.`);
    if (editingId === row.id) {
      resetForm();
    }
    await load(includeArchived);
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Categories</h1>
          <p className="text-sm text-slate-600">
            Two levels maximum; archived slugs stay reserved.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          Include archived
        </label>
      </div>

      <StatusMessage tone="success">{success}</StatusMessage>
      <StatusMessage>{error}</StatusMessage>

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded border border-slate-200 bg-white p-4"
      >
        <h2 className="text-lg font-medium">
          {editingId === null
            ? "Create category"
            : `Edit category #${editingId}`}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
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
            <span>Parent category</span>
            <select
              name="parentId"
              value={form.parentId}
              disabled={busy}
              onChange={(event) => updateForm("parentId", event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            >
              <option value="">Top level</option>
              {parentOptions.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {parent.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>Display order (optional)</span>
            <input
              name="displayOrder"
              value={form.displayOrder}
              disabled={busy}
              onChange={(event) =>
                updateForm("displayOrder", event.target.value)
              }
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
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
                ? "Create category"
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
        <p className="text-sm text-slate-600">Loading categories…</p>
      ) : categories.length === 0 ? (
        <p className="text-sm text-slate-600">No categories yet.</p>
      ) : (
        <div className="space-y-5">
          {groups.map((group) =>
            group.rows.length === 0 ? null : (
              <div key={group.parentId ?? "root"} className="space-y-2">
                <h2 className="text-base font-medium">{group.label}</h2>
                <ul className="divide-y divide-slate-200 rounded border border-slate-200 bg-white">
                  {sortRows(group.rows).map((row, index, orderedRows) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div>
                        <span className="font-medium">{row.name}</span>
                        <span className="ml-2 text-slate-500">/{row.slug}</span>
                        {row.archivedAt !== null && (
                          <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs">
                            Archived
                          </span>
                        )}
                        <span className="ml-2 text-xs text-slate-500">
                          Order {row.displayOrder}
                        </span>
                      </div>
                      {row.archivedAt === null && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy || index === 0}
                            onClick={() =>
                              move(group.parentId, orderedRows, index, -1)
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-50"
                          >
                            Move up
                          </button>
                          <button
                            type="button"
                            disabled={busy || index === orderedRows.length - 1}
                            onClick={() =>
                              move(group.parentId, orderedRows, index, 1)
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-50"
                          >
                            Move down
                          </button>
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
              </div>
            ),
          )}
          {includeArchived &&
            categories.some((row) => row.archivedAt !== null) && (
              <p className="text-xs text-slate-500">
                Archived categories are read-only here.
              </p>
            )}
        </div>
      )}
    </section>
  );
}
