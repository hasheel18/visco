# API specification — proposed contract outline
Implemented in Step 09: `GET /api/health` only. Business endpoints are not implemented; exact paths, payloads, status transitions and validation schemas require approval during each slice. Proposed prefix for future business APIs: `/api/v1`.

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
