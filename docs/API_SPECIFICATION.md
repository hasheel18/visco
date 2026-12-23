# API specification — proposed contract outline
Implemented: `GET /api/health` (Step 09) and the four authentication endpoints under `/api/v1/auth` (Milestone 02 G5-B/G5-C). Business endpoints are not implemented; exact paths, payloads, status transitions and validation schemas require approval during each slice. Proposed prefix for future business APIs: `/api/v1`.

| Area | Proposed resources / operations |
|---|---|
| Public | GET equipment, equipment/:slug, categories, content, settings, FAQs, testimonials |
| Auth | POST login, TOTP verify, logout, password reset request/confirm, recovery; GET session |
| Admin accounts | List/create/deactivate, enrollment and authorized recovery |
| Catalogue | CRUD/archive equipment and categories; manage images, rates and specifications |
| Inventory | Read stock/units; controlled adjustments and movement history |
| Maintenance | Schedule, start, complete, history, reminders |
| Finance | Create/list transactions, void, categories, private attachments, summaries |
| CMS | Manage predefined sections, settings, banners, testimonials, FAQs, SEO |
| Reports/audit | Filtered reads and authorized exports |
| Health | Minimal liveness/readiness endpoints without sensitive details |

Public reads expose only published data and derived availability. Admin endpoints require authenticated, fully 2FA-verified sessions; mutations require CSRF protection. Validate all inputs server-side. Proposed consistent JSON errors with safe message/code, pagination metadata, HTTP 400/401/403/404/409/429/500 as appropriate. Never return secrets or stack traces. Use transactions for state changes and audit records. Define exact OpenAPI contracts before implementation of each module.

## Implemented health contract (Step 09)

`GET /api/health` is a liveness-only endpoint. It returns HTTP 200 with:

```json
{
  "service": "visco",
  "status": "ok",
  "environment": "development",
  "timestamp": "2026-12-08T17:08:40.334Z"
}
```

`environment` reflects validated `NODE_ENV`. The endpoint deliberately makes no database, storage or dependency claim. Unknown API routes return HTTP 404 with `{"error":{"code":"NOT_FOUND","message":"API endpoint not found."}}`; malformed JSON returns HTTP 400 with code `INVALID_JSON`; oversized JSON returns HTTP 413 with code `PAYLOAD_TOO_LARGE`; unexpected failures return HTTP 500 with code `INTERNAL_ERROR`. HTTP responses contain no secrets, file paths or stack traces. React Router separately logs its own route-not-found error with stack frames and absolute file paths to the server console for unknown non-API paths; this is an accepted framework observation and is not included in HTTP responses.

## Implemented authentication contract (`/api/v1/auth`, Milestone 02 G5-B/G5-C)

All four endpoints return JSON errors as `{"error":{"code","message"}}` and set `Cache-Control: no-store`. Responses contain only safe fields: never password hashes, encrypted TOTP secrets, challenge secrets, session tokens or token hashes. The five-field session DTO is `{ id, adminId, totpVerifiedAt, lastActivityAt, expiresAt }`.

Common request-security checks (enforced by `server/src/middleware/csrf.js` before `express.json()` on the `/api/v1/auth` prefix):

| Check | `GET /session` | All `POST` endpoints |
|---|---|---|
| `Origin` equal to validated `PUBLIC_ORIGIN` | Optional; if present, must match exactly | Mandatory; missing, mismatched, malformed or duplicate (comma-joined) values rejected with `403 ORIGIN_INVALID` |
| `Sec-Fetch-Site: same-origin` | Mandatory | Mandatory; missing or different value rejected with `403 FETCH_SITE_INVALID` |
| `Content-Type: application/json` (optionally `; charset=utf-8`) | Not required | Mandatory; rejected with `403 CONTENT_TYPE_INVALID` before Express JSON parsing (malformed JSON on a valid request still returns `400 INVALID_JSON`; oversized body returns `413 PAYLOAD_TOO_LARGE`) |
| Double-submit CSRF (`X-CSRF-Token` matching `visco_csrf` cookie, HMAC-bound) | Not required (issues/rotates a token) | Mandatory; missing, duplicate, malformed, oversized, tampered or wrongly bound cookie/header rejected with `403 CSRF_INVALID` |

Unknown paths under `/api/v1/auth` exhibit deny-by-default behavior: invalid security headers are rejected with `403` before `express.json()` and the `/api` 404 handler; with valid security headers and CSRF token they return JSON `404 NOT_FOUND` (`"API endpoint not found."`). Outside `/api/v1/auth`, `/api/health` and all existing `/api` 404/400/413 behavior is unchanged.

| Endpoint | Request body (strict object; unknown keys rejected) | Success response | Cookies and CSRF | Main error codes |
|---|---|---|---|---|
| `GET /session` | none | `200 {"authenticated": boolean, "session": safeDTO\|null, "csrfToken": string}` | Issues/rotates non-HttpOnly `visco_csrf` (`Path=/; SameSite=Lax[; Secure]`, session-scoped); CSRF bound to `anon` or `session:<id>` | `403 ORIGIN_INVALID`, `403 FETCH_SITE_INVALID` |
| `POST /login` | `{"email": string (max 255), "password": string (1–1024)}`; email normalized via G3 `normalizeEmail` | `200 {"challenge": string, "expiresAt": UTC ISO string, "csrfToken": string}` | **No authenticated `visco_session` cookie**; rotates `visco_csrf` to a fresh `anon`-bound token on every application-level response (including failures and `429`) | `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (generic for bad password and unknown/inactive admin), `403 *` above, `429 RATE_LIMITED` + `Retry-After`, `500 INTERNAL_ERROR` |
| `POST /totp-verify` | `{"challenge": string (16–512, `[A-Za-z0-9._~-]`), "code": string (6 digits)}` | `200 {"authenticated": true, "session": safeDTO, "csrfToken": string}` | On success appends `visco_session` (HttpOnly, `SameSite=Lax`, host-only, session-scoped, `Secure` from https `PUBLIC_ORIGIN`) and rotates `visco_csrf` to `session:<id>`; on failure rotates `visco_csrf` to fresh `anon` and issues no session cookie | `400 VALIDATION_ERROR`, `401 TOTP_INVALID`, `401 CHALLENGE_INVALID`, `401 CHALLENGE_EXPIRED`, `401 INVALID_CREDENTIALS`, `403 *` above, `409 SESSION_CONFLICT`, `429 RATE_LIMITED` + `Retry-After`, `500 INTERNAL_ERROR` |
| `POST /logout` | `{}` (empty strict object) | `200 {"authenticated": false, "session": null, "csrfToken": string}`; idempotent even without a valid session | Appends `visco_session=; Max-Age=0` clear cookie and rotates `visco_csrf` to a fresh `anon` token | `400 VALIDATION_ERROR`, `403 *` above, `500 INTERNAL_ERROR` |

`POST /login` returns a signed five-minute pending challenge only; a verified session is created solely by `POST /totp-verify` through G4's atomic pending-to-authenticated transition. Rate limiting uses persistent `auth_login_attempts` state: five failures per account/IP or TOTP namespace within a 15-minute window produce a 15-minute lockout, with `Retry-After` in seconds on `429 RATE_LIMITED`. When G4 clears an invalid or absent session cookie with `setHeader("Set-Cookie", ...)` and G5-B issues a replacement on TOTP success, the newly issued `visco_session` header is appended afterwards so browsers apply the later cookie value.
