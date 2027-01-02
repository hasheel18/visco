const adminBase = "/api/v1/admin";

export function readCsrfCookie(cookieText = globalThis.document?.cookie ?? "") {
  const entries = String(cookieText ?? "").split(";");
  for (const entry of entries) {
    const [name, ...rest] = entry.trim().split("=");
    if (name === "visco_csrf" && rest.length > 0) {
      return rest.join("=");
    }
  }
  return null;
}

export async function catalogueRequest(
  path,
  { method = "GET", body, query = null } = {},
) {
  const safeMethod = method.toUpperCase();
  const isWrite = safeMethod !== "GET" && safeMethod !== "HEAD";
  const headers = { Accept: "application/json" };
  if (isWrite) {
    headers["Content-Type"] = "application/json";
    const csrfToken = readCsrfCookie();
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  const params = query
    ? new URLSearchParams(
        Object.entries(query).filter(
          ([, value]) => value !== undefined && value !== null && value !== "",
        ),
      ).toString()
    : "";
  const url = `${adminBase}${path}${params ? `?${params}` : ""}`;

  let response;
  try {
    response = await fetch(url, {
      method: safeMethod,
      headers,
      credentials: "same-origin",
      body: isWrite ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: "Unable to reach the server. Please try again.",
    };
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      data,
      error: data?.error?.message ?? "Request could not be completed.",
    };
  }
  return { ok: true, status: response.status, data, error: null };
}

export function listCategories(query) {
  return catalogueRequest("/categories", { query });
}

export function createCategory(payload) {
  return catalogueRequest("/categories", { method: "POST", body: payload });
}

export function patchCategory(id, payload) {
  return catalogueRequest(`/categories/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function reorderCategories(payload) {
  return catalogueRequest("/categories/order", {
    method: "PUT",
    body: payload,
  });
}

export function archiveCategory(id) {
  return catalogueRequest(`/categories/${id}/archive`, {
    method: "POST",
    body: {},
  });
}

export function listEquipment(query) {
  return catalogueRequest("/equipment", { query });
}

export function getEquipment(id) {
  return catalogueRequest(`/equipment/${id}`);
}

export function createEquipment(payload) {
  return catalogueRequest("/equipment", { method: "POST", body: payload });
}

export function patchEquipment(id, payload) {
  return catalogueRequest(`/equipment/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function archiveEquipment(id) {
  return catalogueRequest(`/equipment/${id}/archive`, {
    method: "POST",
    body: {},
  });
}

export function getEquipmentPricing(id) {
  return catalogueRequest(`/equipment/${id}/pricing`);
}

export function putEquipmentPricing(id, payload) {
  return catalogueRequest(`/equipment/${id}/pricing`, {
    method: "PUT",
    body: payload,
  });
}
