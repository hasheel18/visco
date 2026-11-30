# Development roadmap
Hybrid scheduling; estimates assume 15–20 hours/week, 300–400 hours total. Quality takes priority.

| Milestone | Weeks | Deliverable / acceptance gate |
|---|---|---|
| 01 Foundation | 1 | Repo, tools, SSR proof, API, MySQL migrations, lint/test setup |
| 02 Authentication | 2–3 | Secure sessions, TOTP, recovery, admin management, audit foundation |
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

Release checkpoints: core (1–6), business management (7–9), UX (10), full production (11–12). Earlier commercial release requires applicable security, backup, hosting, monitoring and acceptance gates first.

Definition of done: approved scope, migrations verified, API/UI integrated, validation/security, edge cases, responsive checks, actual test results, human review, documentation updated and approved Git commit.
