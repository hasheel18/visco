# API specification — proposed contract outline
Implemented: `GET /api/health` (Step 09), six authentication endpoints under `/api/v1/auth` (Milestone 02 G5-B/G5-C/G8), and the admin category/equipment foundation under `/api/v1/admin` (Milestone 03 G1). Other business endpoints are not implemented; exact paths, payloads, status transitions and validation schemas require approval during each slice. Proposed prefix for future business APIs: `/api/v1`.

| Area | Proposed resources / operations |
|---|---|
| Public | GET equipment, equipment/:slug, categories, content, settings, FAQs, testimonials |
| Auth | Implemented: GET session, POST login, TOTP verify, logout, enrollment start/verify; deferred to later milestones: password reset request/confirm, recovery |
| Admin accounts | Deferred to later milestones: list/create/deactivate, authorized recovery (first-admin bootstrap and initial TOTP enrollment are implemented in G8) |
| Catalogue | Implemented (G1): admin category/equipment CRUD, archive, listing and category ordering under `/api/v1/admin`; deferred to later slices: images, rates, specifications, featured management, public reads |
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

## Implemented authentication contract (`/api/v1/auth`, Milestone 02 G5-B/G5-C/G8)

All six endpoints return JSON errors as `{"error":{"code","message"}}` and set `Cache-Control: no-store`. Responses contain only safe fields: never password hashes, encrypted TOTP secrets, challenge secrets, session tokens or token hashes. The five-field session DTO is `{ id, adminId, totpVerifiedAt, lastActivityAt, expiresAt }`.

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
| `POST /enrollment/start` | `{"token": string (16–512), "email": string (max 255), "password": string (1–1024)}`; email normalized | `200 {"confirmChallenge": string, "otpauthUri": string, "qrSvg": string, "expiresAt": UTC ISO string, "csrfToken": string}`; never returns TOTP secret or encrypted blob | Rotates `visco_csrf` to fresh `anon` token on every application-level response | `400 VALIDATION_ERROR`, `401 ENROLLMENT_INVALID` / `ENROLLMENT_EXPIRED` / `ENROLLMENT_CONSUMED`, `403 *` above, `409 ENROLLMENT_CONFLICT`, `500 INTERNAL_ERROR` |
| `POST /enrollment/verify` | `{"confirmChallenge": string (16–512), "code": string (6 digits)}` | `200 {"enrolled": true, "csrfToken": string}`; completion sets `admins.totp_enrolled_at` only after valid TOTP | Rotates `visco_csrf` to fresh `anon` token; no `visco_session` cookie (admin signs in via `/login`) | `400 VALIDATION_ERROR`, `401 ENROLLMENT_INVALID` / `ENROLLMENT_EXPIRED` / `ENROLLMENT_CONSUMED` / `TOTP_INVALID`, `403 *` above, `409 ENROLLMENT_CONFLICT`, `500 INTERNAL_ERROR` |

The first admin and its single-use 5-minute `initial_enrollment` invitation are created by the interactive `npm run cli:create-first-admin` CLI (advisory lock `visco_first_admin`, no password arguments or secret logging). Enrollment start and completion each execute their state changes in one G1 transaction (invitation consumption + encrypted secret + confirm challenge; confirmation + confirm-challenge consumption). Protected `/admin/login`, `/admin/enroll`, session-aware `AdminLayout` and authenticated `Dashboard` consume these endpoints and display only safe session DTO fields.

`POST /login` returns a signed five-minute pending challenge only; a verified session is created solely by `POST /totp-verify` through G4's atomic pending-to-authenticated transition. Rate limiting uses persistent `auth_login_attempts` state: five failures per account/IP or TOTP namespace within a 15-minute window produce a 15-minute lockout, with `Retry-After` in seconds on `429 RATE_LIMITED`. When G4 clears an invalid or absent session cookie with `setHeader("Set-Cookie", ...)` and G5-B issues a replacement on TOTP success, the newly issued `visco_session` header is appended afterwards so browsers apply the later cookie value.

## Implemented admin catalogue contract (`/api/v1/admin`, Milestone 03 G1)

These endpoints are mounted only when `AUTH_ENABLED=true`. Every route requires a verified TOTP-authenticated administrator session (`401 UNAUTHORIZED` otherwise) and passes through the same G5-B CSRF middleware as `/api/v1/auth`, mounted on `/api/v1/admin` before `express.json()`: exact `Origin` equality against validated `PUBLIC_ORIGIN` (optional on `GET`/`HEAD`, mandatory otherwise → `403 ORIGIN_INVALID`), mandatory `Sec-Fetch-Site: same-origin` (`403 FETCH_SITE_INVALID`), JSON `Content-Type` on `POST`/`PUT`/`PATCH` (`403 CONTENT_TYPE_INVALID`; malformed JSON `400 INVALID_JSON`, oversized body `413 PAYLOAD_TOO_LARGE`), and HMAC double-submit `X-CSRF-Token` matching the `visco_csrf` cookie bound to `session:<id>` (`403 CSRF_INVALID`). `Cache-Control: no-store` is set for all requests; CSRF rotates on every application-level catalogue response (including business/validation errors) and not on invalid security-header responses. Unknown paths under `/api/v1/admin` return `401 UNAUTHORIZED` when unauthenticated and JSON `404 NOT_FOUND` when authenticated. All errors use `{"error":{"code","message"}}` with static, safe messages; unexpected failures return `500 INTERNAL_ERROR` without stack traces, SQL errors or secrets.

Response DTOs (UTC ISO timestamp strings; `null` for absent values):

- `CategoryDTO`: `{ id, parentId, name, slug, description, displayOrder, archivedAt, createdAt, updatedAt }`
- `EquipmentDTO`: `{ id, categoryId, name, slug, description, trackingMode, pricingMode, featuredOrder, archivedAt, createdAt, updatedAt }` (`featuredOrder` is always `null` in G1)

| Endpoint | Request fields / query | Success response | Main error codes |
|---|---|---|---|
| `GET /categories` | Query: `includeArchived=true\|false` (default `false`), optional `parentId` (positive integer; omitted returns all active levels) | `200 {"items": [CategoryDTO]}` ordered by `display_order ASC, id ASC` | `400 VALIDATION_ERROR`, `403 *`, `401 UNAUTHORIZED` |
| `GET /categories/:id` | Path: positive integer `id` | `200 CategoryDTO` (archived categories visible to admin) | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND` |
| `POST /categories` | Strict `{name, slug?, description?, parentId?, displayOrder?}` | `201 CategoryDTO` | `400 VALIDATION_ERROR` / `HIERARCHY_DEPTH_EXCEEDED` / `CATEGORY_CYCLE`, `401 UNAUTHORIZED`, `403 *`, `404 PARENT_NOT_FOUND`, `409 SLUG_CONFLICT` / `CATEGORY_ARCHIVED` |
| `PATCH /categories/:id` | Partial strict object of create fields; at least one field required | `200 CategoryDTO` | `400 VALIDATION_ERROR` / `HIERARCHY_DEPTH_EXCEEDED` / `CATEGORY_CYCLE`, `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND` / `PARENT_NOT_FOUND`, `409 ARCHIVED_RECORD` / `SLUG_CONFLICT` / `CATEGORY_ARCHIVED` / `CATEGORY_HAS_ACTIVE_CHILDREN` |
| `PUT /categories/order` | Strict `{parentId?, orderedIds}`; `parentId` omitted or `null` means top-level (or a positive level-1 parent ID); `orderedIds` must be the exact distinct set of active sibling IDs | `200 {"items": [CategoryDTO]}` in requested order with `displayOrder` `0..n-1` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *`, `404 PARENT_NOT_FOUND`, `409 ORDER_CONFLICT` / `CATEGORY_ARCHIVED` / `HIERARCHY_DEPTH_EXCEEDED` |
| `POST /categories/:id/archive` | Strict `{}` (empty object) | `200 CategoryDTO` with `archivedAt` set | `400 VALIDATION_ERROR` (plus `400 INVALID_JSON` for JSON `null`), `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND`, `409 ALREADY_ARCHIVED` / `CATEGORY_HAS_ACTIVE_CHILDREN` / `CATEGORY_IN_USE` |
| `GET /equipment` | Query: `includeArchived=true\|false` (default `false`), optional `categoryId`, `q` (max 200 characters), `page` (default `1`, max `1000000`), `pageSize` (default `20`, max `100`) | `200 {"items": [EquipmentDTO], "page": number, "pageSize": number, "total": number}` ordered by `created_at DESC, id DESC` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *` |
| `GET /equipment/:id` | Path: positive integer `id` | `200 EquipmentDTO` (archived equipment visible to admin) | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND` |
| `POST /equipment` | Strict `{categoryId, name, slug?, description?, trackingMode, pricingMode}` | `201 EquipmentDTO` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *`, `404 CATEGORY_NOT_FOUND`, `409 SLUG_CONFLICT` / `CATEGORY_ARCHIVED` |
| `PATCH /equipment/:id` | Partial strict object of create fields; at least one field required | `200 EquipmentDTO` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND` / `CATEGORY_NOT_FOUND`, `409 ARCHIVED_RECORD` / `SLUG_CONFLICT` / `CATEGORY_ARCHIVED` |
| `POST /equipment/:id/archive` | Strict `{}` (empty object) | `200 EquipmentDTO` with `archivedAt` set | `400 VALIDATION_ERROR` (plus `400 INVALID_JSON` for JSON `null`), `401 UNAUTHORIZED`, `403 *`, `404 NOT_FOUND`, `409 ALREADY_ARCHIVED` |

Validation and business rules: request bodies and query objects reject unknown keys; category names are trimmed to 1–150 characters and equipment names to 1–200, control characters are rejected (description allows tab/newline/carriage return, max 5000 characters); `displayOrder` is an integer `0..4294967295`; `trackingMode` is `individual` or `bulk`; `pricingMode` is `rates` or `inquiry_only` (a `rates` listing may temporarily have no `equipment_pricing` rows). Slugs match `^[a-z0-9]+(?:-[a-z0-9]+)*$` (lowercase/trim normalized) and are derived from `name` when omitted; uniqueness spans active and archived rows, and concurrent duplicate-key errors (`ER_DUP_ENTRY`) are mapped to `409 SLUG_CONFLICT`. Categories support two levels maximum (`parent_id` must be `null` or reference an active level-1 category); self-parenting, descendant cycles and moving a category with active children under a parent are rejected. Category references on equipment must exist and be active. Delete is archive-only (`archived_at IS NULL` guards in all updates and default listings), with no physical deletion or restore in G1; archived records remain in the database, are immutable (`409 ARCHIVED_RECORD`), and category archiving is blocked while active children (`409 CATEGORY_HAS_ACTIVE_CHILDREN`) or active equipment (`409 CATEGORY_IN_USE`) reference it. No public catalogue endpoints, media, rates, specifications, featured management or audit writes are exposed in G1.
