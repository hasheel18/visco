# API specification — proposed contract outline
No endpoints implemented. Exact paths, payloads, status transitions and validation schemas require approval during each slice. Proposed prefix `/api/v1`.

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
