async function request(path, { method = "GET", body, csrfToken } = {}) {
  const headers = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }
  const response = await fetch(`/api/v1/auth${path}`, {
    method,
    headers,
    credentials: "same-origin",
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

export function getSession() {
  return request("/session");
}

export function login({ email, password, csrfToken }) {
  return request("/login", {
    method: "POST",
    body: { email, password },
    csrfToken,
  });
}

export function verifyTotp({ challenge, code, csrfToken }) {
  return request("/totp-verify", {
    method: "POST",
    body: { challenge, code },
    csrfToken,
  });
}

export function logout({ csrfToken }) {
  return request("/logout", { method: "POST", body: {}, csrfToken });
}

export function startEnrollment({ token, email, password, csrfToken }) {
  return request("/enrollment/start", {
    method: "POST",
    body: { token, email, password },
    csrfToken,
  });
}

export function verifyEnrollment({ confirmChallenge, code, csrfToken }) {
  return request("/enrollment/verify", {
    method: "POST",
    body: { confirmChallenge, code },
    csrfToken,
  });
}

export function errorMessage(data, fallback) {
  return data?.error?.message ?? fallback;
}
