# Development roadmap
Hybrid scheduling; estimates assume 15–20 hours/week, 300–400 hours total. Quality takes priority.

| Milestone | Weeks | Deliverable / acceptance gate |
|---|---|---|
| 01 Foundation | 1 | Repo, tools, SSR proof, API, MySQL migrations, test setup; the dedicated ESLint, Prettier and code quality setup stage belongs to Milestone 01 (Step 11) |
| 02 Authentication | 2–3 | Secure sessions, TOTP, first-admin enrollment and protected admin access; recovery, admin management and audit foundation reassigned to later milestones by owner decision (see below) |
| 03 Equipment | 4–5 | Categories, listings, media, pricing, specifications, featured management |
| 04 Inventory | 6–7 | Individual/bulk tracking, derived availability, atomic adjustments |
| 05 Public website | 8–9 | Responsive SSR catalogue, details, inquiries, contact, SEO |
| 06 CMS | 10 | Structured content, settings, FAQ, testimonials, banners |
| 07 Maintenance | 11–12 | Scheduling, history, reminders, atomic stock transitions |
| 08 Finances | 13–14 | Cashbook, private receipts, paid maintenance expense integration |
| 09 Reporting | 15 | Dashboard, charts, audit UI, PDF/CSV exports |
| 10 UX | 16–17 | PWA, dark mode, animation and accessibility/performance polish |
| 11 Hardening | 18–19 | Security, restore tests, E2E, business acceptance |
| 12 Deployment | 20 | Hosting, domain, HTTPS, monitoring, production verification |

The dedicated ESLint, Prettier and code quality setup stage belongs to Milestone 01 (Step 11 in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md)). It was adopted in Step 11 Group 3 (ESLint/Prettier) and CI was added in Group 4 and verified through PR #9; no new dependency was introduced.

Milestone 01 was closed in Step 12 Group C (documentation-only closure in the working tree; PR #10, `f04b9f7`, completed Step 11 Group 4 and is not a Group C closure PR). Milestone 02 **Authentication** G1–G8 (migrations/transaction helper, security configuration, cryptography primitives, session foundation, repositories/throttling, authentication endpoints and CSRF, production composition, integration tests, documentation, active-administrator session revalidation, first-admin CLI, atomic TOTP enrollment and protected admin UI) are implemented and committed on `integration/m2-1` through `7a06b566` and verified locally with 261 passing server tests and 9 passing client tests. **Owner-approved scope decision:** recovery codes/password reset, admin account management and audit foundation (`audit_logs`) are moved out of Milestone 02 and assigned to later milestones; Milestone 02 retains the completed G1–G8 scope. Closure awaits developer self-review, explicit approval and the integration-branch PR to `main`. See [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) and [DECISIONS.md](DECISIONS.md).

Release checkpoints: core (1–6), business management (7–9), UX (10), full production (11–12). Earlier commercial release requires applicable security, backup, hosting, monitoring and acceptance gates first.

Definition of ready and definition of done: authoritative checklists in [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md#12-definition-of-ready-and-definition-of-done). Foundation/tooling verification status is recorded in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).
