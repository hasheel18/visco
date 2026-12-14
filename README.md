# Visco

Construction equipment rental website and internal business management system.

> **Status:** Milestone 01 — Foundation. Frontend and Express backend foundations are implemented and verified locally; MySQL, automated tests and CI are not started. [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) is the authoritative progress tracker.

---

## Project overview

Visco is a single-vendor construction equipment rental business website with a public catalogue and a secure internal administration portal. Customers discover equipment, view prices and derived availability, and contact the business by WhatsApp or telephone. Administrators manage listings, stock, maintenance, cashbook and website content.

The system is designed as a maintainable, secure commercial application delivered in phased vertical slices. It deliberately excludes customer accounts, online booking and payment, rental transactions, customer identity records, invoices, deposits and return tracking. Inventory and cashbook are maintained manually; availability is derived from inventory. See [PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) and [REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Planned public website features

| Area | Planned capability |
|---|---|
| Discovery | Homepage, equipment catalogue, categories, search and filters, equipment details |
| Commercial information | Rental pricing, derived availability status |
| Contact | WhatsApp inquiry, direct telephone calls, contact information and maps |
| Content | About us, testimonials and FAQ |

These capabilities are planned requirements, not implemented features.

## Planned admin dashboard features

| Area | Planned capability |
|---|---|
| Access | Secure login with mandatory TOTP, recovery and activity logs |
| Equipment | Listings, categories, images, pricing, specifications, featured items and availability |
| Inventory | Individual and bulk stock quantities with derived availability |
| Maintenance | Scheduling, history, reminders and atomic stock transitions |
| Finance | Revenue and expense cashbook with private receipts and report export |
| Content | Structured content, banners, testimonials, FAQ, business settings and SEO metadata |

All admin capabilities are planned requirements; the current `/admin` route is an unauthenticated foundation placeholder only.

## Technology stack

| Technology | Responsibility | Status |
|---|---|---|
| JavaScript | Shared language across client and server | Implemented for the frontend |
| React + Vite | Component UI and build tooling | Frontend foundation implemented with pinned dependencies |
| React Router framework mode | Routing, public SSR and client-oriented admin rendering | Implemented with configuration-based routes |
| Tailwind CSS | Responsive utility styling | Implemented with v4 Vite plugin and explicit source detection |
| Node.js + Express | HTTP API foundation, static assets and React Router SSR host | Implemented in Step 09 with Express 5; `GET /api/health` only |
| MySQL + mysql2 | Relational data, parameterized SQL and transactions | Planned; not implemented |
| Git + GitHub | Version control and review | In use; branch-protection configuration reviewed, individual restrictions untested |
| GitHub Actions | Future automated verification and controlled releases | Mandatory checks deferred to Step 11 |
| OpenCode | Supervised AI development assistant under a free-only model policy | In use |
| Cloudinary, Motion, Lucide React, Recharts | Proposed media, animation, icons and charts | Proposed; not adopted |
| React Hook Form, Zod, Nodemailer | Proposed forms, validation and SMTP | Proposed; not adopted |
| express-session, Argon2id, otplib, qrcode, Helmet | Proposed authentication/security libraries | Proposed; not adopted |
| Vitest, React Testing Library, Supertest, Playwright | Proposed test stack | Setup deferred to Step 11 |
| Pino, Sentry, UptimeRobot | Proposed logging, errors and uptime monitoring | Proposed; not adopted |

Exact installed client and server versions, their responsibilities and packaging strategy are recorded in [TECH_STACK.md](docs/TECH_STACK.md). Docker, hosting and external providers remain open.

## High-level architecture

The target is a three-tier modular monolith in one repository:

- One React application with separate public and admin layout trees; public pages are server-rendered for discoverability.
- An Express REST API foundation for HTTP concerns, `/api/health`, static assets and React Router SSR; authentication, permissions, validation and stock calculations remain future work.
- Layered backend boundaries: routes and controllers translate HTTP, services own business rules and transactions, repositories own parameterized SQL, and middleware and validators handle cross-cutting checks.
- MySQL for relational data; public media through a provider and private attachments through authenticated, non-public storage.
- Environment-based secrets, separate local/staging/production data and same-origin topology preferred where possible.

React Router framework-mode SSR is implemented and verified locally; global SSR remains enabled, with the admin route rendered client-oriented via `clientLoader`. Express integration is implemented: separate Vite and Express servers in development (Vite proxies `/api`), and one Express process serving API, static assets and SSR in production. Deployment topology and physical schema are not final. [ARCHITECTURE.md](docs/ARCHITECTURE.md) is authoritative for topology and trust boundaries.

## Repository structure

```text
visco/
├── AGENTS.md, LICENSE, README.md, .gitignore, opencode.json
├── client/                     Independent npm manifest (no workspaces)
│   ├── package.json            private, type: module, exact pinned versions
│   ├── package-lock.json       Reproducible install
│   ├── vite.config.js          React Router + Tailwind plugins; localhost server
│   ├── app/
│   │   ├── root.jsx            HTML document shell and stylesheet import
│   │   ├── routes.js           Configuration-based route table
│   │   ├── layouts/            public.jsx, admin.jsx (minimal verification shells)
│   │   ├── routes/             public/home.jsx, admin/dashboard.jsx
│   │   ├── components/, lib/   Empty placeholders (.gitkeep)
│   │   └── styles/app.css      Tailwind v4 with source(none) + @source "../"
│   ├── public/favicon.svg      Temporary foundation favicon
│   └── tests/                  Empty placeholder (.gitkeep)
├── server/                     Independent npm manifest; Express 5 API and SSR host (Step 09)
│   ├── package.json, package-lock.json
│   └── src/                    app.js, server.js, config/, routes/, controllers/, middleware/
├── database/                   Migrations and seeds — not implemented (Step 10)
├── tests/                      E2E/fixtures/support placeholders — Step 11
└── docs/                       Authoritative project documentation
```

The `database/` and `tests/` directories still contain their `.gitkeep` placeholders. `server/src/db/`, `services/`, `repositories/` and `validators/` remain placeholders for future slices. No migrations, automated test specifications or CI configuration exist.

## Local development and production commands

Development uses two servers bound to loopback: Vite at `http://127.0.0.1:5173` and Express at `http://127.0.0.1:3001`. Vite proxies `/api` to Express. The admin placeholder must not be exposed publicly.

| Location | Command | Purpose |
|---|---|---|
| `client/` | `npm ci` | Reproducible client install from the lockfile |
| `client/` | `npm run dev` | Vite/React Router dev server on `127.0.0.1:5173` |
| `client/` | `npm run dev:api` | Express dev server on `127.0.0.1:3001` (run in a second terminal) |
| `server/` | `npm ci` | Reproducible server install from the lockfile |
| `server/` | `npm run dev` | Express dev server with restart on file changes |
| `client/` | `npm run build` | Client and SSR build into `client/build/` |
| repository root | `$env:NODE_ENV = "production"; $env:PORT = "3020"; node server/src/server.js` | Production-style Express server (PowerShell example; run after the client build) |
| `client/` | `npm run preview` | Temporary `@react-router/serve` preview, retained as a fallback |

In production mode Express serves `/api`, the built static assets and React Router SSR from one origin; it resolves `client/build/` with absolute paths and does not require `client/` as the working directory. Set `HOST` explicitly if a non-loopback bind is required by a future hosting topology.

Verification results (dependency tree, audit, builds, development proxy, SSR, production smoke tests, browser hydration/navigation checks and graceful shutdown) are in [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) and [TESTING.md](docs/TESTING.md).

## Documentation index

| Document | Purpose |
|---|---|
| [PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) | Business purpose and goals |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | Functional requirements, business rules and exclusions |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Topology and trust boundaries |
| [TECH_STACK.md](docs/TECH_STACK.md) | Approved and installed technologies |
| [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | Conceptual data model and integrity requirements |
| [ENGINEERING_STANDARDS.md](docs/ENGINEERING_STANDARDS.md) | Conventions, Git workflow, gates and DoR/DoD |
| [SECURITY.md](docs/SECURITY.md) | Authoritative security controls and repository security record |
| [TESTING.md](docs/TESTING.md) | Testing strategy and foundation verification results |
| [ROADMAP.md](docs/ROADMAP.md) | Milestones and release checkpoints |
| [DECISIONS.md](docs/DECISIONS.md) | Decision register and ADR index |
| [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Authoritative live status, task log and technical debt |
| [UI_UX_GUIDELINES.md](docs/UI_UX_GUIDELINES.md) | Interface guidance |

## Development workflow

- Read [AGENTS.md](AGENTS.md) before any work. Plans require explicit approval before edits.
- No dependency installation, schema change, Git operation or deployment without explicit developer approval.
- Work proceeds in small, reviewable vertical slices with developer self-review and explicit approval; this is not independent peer review.
- Staged secret scanning is a mandatory manual gate until automated CI integration; automated tests, ESLint/Prettier and quality gates are deferred to Step 11.
- AI assistance uses free-only models with human supervision; AI-generated reviews are advisory only.
- Never commit secrets, production data, backups or private receipts. The admin placeholder is unauthenticated; client rendering and `noindex` are not security controls.

## License

Proprietary — All Rights Reserved. Copyright (c) 2026 Dhanusha Hasheel. The complete terms are in [LICENSE](LICENSE). Public GitHub visibility is authorized by the business owner and grants no unrestricted right to use, modify or redistribute Visco; third-party components retain their respective licences.
