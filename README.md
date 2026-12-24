# Visco

Construction equipment rental website and internal business management system.

> **Status:** Milestone 01 closure documented in Step 12 Group C; documentation closure prepared in the working tree; integration pending review and approval. Milestone 02 — Authentication G1–G8 (session/TOTP foundation, repositories, persistent throttling, `/api/v1/auth` endpoints, CSRF/Origin/Fetch Metadata protection, production composition, integration tests, documentation, active-administrator session revalidation, interactive first-admin CLI, atomic TOTP enrollment and protected admin UI) is implemented and committed on `integration/m2-1` through `7a06b566` and verified locally with 261 passing server tests and 9 passing client tests. By owner-approved scope decision, recovery codes/password reset, admin account management and audit foundation (`audit_logs`) are moved to later milestones; M2 closure awaits developer self-review, explicit approval and an integration-branch PR. Frontend, Express backend and MySQL database foundations are implemented and verified locally with mocked/static checks; the schema was not executed against a MySQL server. A frontend Vitest/React Testing Library unit/component suite was added in Step 11 Group 2 and root-only ESLint/Prettier tooling in Step 11 Group 3; CI was added in Step 11 Group 4 — PR #9 (`5a8a171`) merged it and PR #10 (`f04b9f7`) completed Group 4 by moving Gitleaks after checkout (PR #10 is not the Group C closure PR). Both revisions passed GitHub Actions: PR #9 run `50372773068` and PR #10 head check `155744129307` / `main` run `50475103887` (all 15 steps, Gitleaks step 3 before Node.js setup). Supertest API tests and browser E2E are not implemented. [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) is the authoritative progress tracker.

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

All admin capabilities are planned requirements; `/admin` currently provides authenticated login, TOTP enrollment and a session-protected dashboard, with no business management screens yet.

## Technology stack

| Technology | Responsibility | Status |
|---|---|---|
| JavaScript | Shared language across client and server | Implemented for the frontend |
| React + Vite | Component UI and build tooling | Frontend foundation implemented with pinned dependencies |
| React Router framework mode | Routing, public SSR and client-oriented admin rendering | Implemented with configuration-based routes |
| Tailwind CSS | Responsive utility styling | Implemented with v4 Vite plugin and explicit source detection |
| Node.js + Express | HTTP API, static assets and React Router SSR host | Express 5 foundation plus `/api/health` and six `/api/v1/auth` endpoints (session/TOTP login, logout, enrollment, CSRF); no business endpoints yet |
| MySQL + mysql2 | Relational data, parameterized SQL and transactions | Lazy pool, validated config, migration runner, 24-table initial schema and auth migrations `0002`/`0003`; auth repositories use parameterized SQL; no live MySQL execution yet |
| Git + GitHub | Version control and review | In use; branch-protection configuration reviewed, individual restrictions untested |
| GitHub Actions | CI verification on pull requests and pushes to `main` | Implemented in Step 11 Group 4 (PR #9); required status checks not confirmed as enforced |
| OpenCode | Supervised AI development assistant under a free-only model policy | In use |
| Cloudinary, Motion, Lucide React, Recharts | Proposed media, animation, icons and charts | Proposed; not adopted |
| React Hook Form, Zod, Nodemailer | Proposed forms, validation and SMTP | Proposed; not adopted |
| Argon2id (`@node-rs/argon2`), otplib, qrcode | Password hashing, TOTP, enrollment QR and GUI | Implemented in G3/G5-B/G8; custom MySQL-backed sessions (no `express-session`); Helmet/CSP proposed, not adopted |
| Vitest 5.1.2, React Testing Library 16.3.3, jsdom 29.1.1 | Frontend unit/component tests | Implemented in Step 11 Group 2 and G8 (9 tests passing) |
| ESLint 9.39.5, Prettier 3.10.3 | Root-only lint and format gates | Implemented in Step 11 Group 3; client/server manifests unchanged |
| Supertest, Playwright | Proposed API integration and browser E2E | Deferred to later Step 11 groups |
| Pino, Sentry, UptimeRobot | Proposed logging, errors and uptime monitoring | Proposed; not adopted |

Exact installed client and server versions, their responsibilities and packaging strategy are recorded in [TECH_STACK.md](docs/TECH_STACK.md). Docker, hosting and external providers remain open.

## High-level architecture

The target is a three-tier modular monolith in one repository:

- One React application with separate public and admin layout trees; public pages are server-rendered for discoverability.
- An Express REST API for HTTP concerns, `/api/health`, `/api/v1/auth` (session/TOTP login, logout, CSRF, persistent throttling), static assets and React Router SSR; business authorization, stock calculations and recovery/admin management remain future work.
- Layered backend boundaries: routes and controllers translate HTTP, services own business rules and transactions, repositories own parameterized SQL, and middleware and validators handle cross-cutting checks.
- MySQL for relational data; public media through a provider and private attachments through authenticated, non-public storage.
- Environment-based secrets, separate local/staging/production data and same-origin topology preferred where possible.

React Router framework-mode SSR is implemented and verified locally; global SSR remains enabled, with the admin route rendered client-oriented via `clientLoader`. Express integration is implemented: separate Vite and Express servers in development (Vite proxies `/api`), and one Express process serving API, static assets and SSR in production. The physical schema is defined in the Step 10 initial migration; deployment topology is not final. [ARCHITECTURE.md](docs/ARCHITECTURE.md) is authoritative for topology and trust boundaries.

## Repository structure

```text
visco/
├── AGENTS.md, LICENSE, README.md, .gitignore, opencode.json
├── package.json, package-lock.json   Root-only lint/format tooling (no workspaces)
├── eslint.config.js            Flat ESLint config (client JS/JSX, server Node.js)
├── .prettierrc.json, .prettierignore  Formatting rules and exclusions
├── client/                     Independent npm manifest (no workspaces)
│   ├── package.json            private, type: module, exact pinned versions
│   ├── package-lock.json       Reproducible install
│   ├── vite.config.js          React Router + Tailwind plugins; localhost server
│   ├── vitest.config.js        Dedicated jsdom test config (OXC automatic JSX)
│   ├── app/
│   │   ├── root.jsx            HTML document shell and stylesheet import
│   │   ├── routes.js           Configuration-based route table
│   │   ├── layouts/            public.jsx, admin.jsx (minimal verification shells)
│   │   ├── routes/             public/home.jsx, admin/dashboard.jsx
│   │   ├── components/, lib/   Empty placeholders (.gitkeep)
│   │   └── styles/app.css      Tailwind v4 with source(none) + @source "../"
│   ├── public/favicon.svg      Temporary foundation favicon
│   └── tests/                  setup.js and routes/ Vitest component tests
├── server/                     Independent npm manifest; Express 5 API, SSR host and DB foundation (Steps 09–10)
│   ├── package.json, package-lock.json
│   ├── .env.example            Placeholders only; runtime DML and migration DDL credentials
│   └── src/                    app.js, server.js, config/, routes/, controllers/, middleware/, db/
├── database/                   Migration SQL files; seeds placeholder
├── tests/                      E2E/fixtures/support placeholders — Step 11
└── docs/                       Authoritative project documentation
```

The root `tests/` directory still contains its `.gitkeep` placeholders; `client/tests/` now holds the frontend unit/component suite. `database/migrations/` contains the initial 24-table business migration plus auth migrations `0002`/`0003`; `database/seeds/` retains its `.gitkeep`. `server/src/db/` contains the pool, migration runner and CLI; `server/src/services/`, `repositories/`, `validators/`, `middleware/` and `config/auth.js` now contain authentication composition, session/throttle repositories, services, CSRF and strict payload validation. A `node:test` unit and loopback integration suite covers Step 10 database code and Milestone 02 G1–G8 (261 passing server tests); a Vitest suite covers the frontend (9 passing tests); Supertest API tests and browser E2E are not implemented; CI was added in Step 11 Group 4 and verified through PR #9.

## Local development and production commands

Development uses two servers bound to loopback: Vite at `http://127.0.0.1:5173` and Express at `http://127.0.0.1:3001`. Vite proxies `/api` to Express. Admin pages require `AUTH_ENABLED=true`, a first admin created via the CLI and completed TOTP enrollment; no business authorization or admin management screens exist yet.

| Location | Command | Purpose |
|---|---|---|
| repository root | `npm ci` | Reproducible install of root lint/format tooling |
| repository root | `npm run lint` / `npm run lint:fix` | ESLint check/fix across `client/` and `server/` |
| repository root | `npm run format:check` / `npm run format` | Prettier check/write for JS/JSX/JSON only |
| `client/` | `npm ci` | Reproducible client install from the lockfile |
| `client/` | `npm run dev` | Vite/React Router dev server on `127.0.0.1:5173` |
| `client/` | `npm run dev:api` | Express dev server on `127.0.0.1:3001` (run in a second terminal) |
| `server/` | `npm ci` | Reproducible server install from the lockfile |
| `server/` | `npm run dev` | Express dev server with restart on file changes |
| `server/` | copy `.env.example` to `.env` and set local values | Supply DB settings; set `AUTH_ENABLED=true` and synthetic 32-byte `TOTP_ENCRYPTION_KEY`, `CHALLENGE_KEY`, `THROTTLE_KEY` to enable local auth; real credentials must never be committed |
| `server/` | `npm run migrate:status` | Report server version, DIRTY state and applied/pending migrations |
| `server/` | `npm run migrate:up` | Apply pending migrations with the separate DDL-capable account |
| `server/` | `npm run cli:create-first-admin` | Interactive TTY-only first-admin creation and single-use 5-minute TOTP enrollment invitation |
| `client/` | `npm test` | Run the frontend Vitest unit/component suite once |
| `client/` | `npm run test:watch` | Run frontend tests in watch mode |
| `client/` | `npm run build` | Client and SSR build into `client/build/` |
| repository root | `$env:NODE_ENV = "production"; $env:PORT = "3020"; node server/src/server.js` | Production-style Express server (PowerShell example; run after the client build) |
| `client/` | `npm run preview` | Temporary `@react-router/serve` preview, retained as a fallback |

In production mode Express serves `/api`, the built static assets and React Router SSR from one origin; it resolves `client/build/` with absolute paths and does not require `client/` as the working directory. Production requires `AUTH_ENABLED=true`, valid runtime DB credentials, all three 32-byte security keys, an explicit https `PUBLIC_ORIGIN` and an explicit `TRUST_PROXY`; startup fails closed otherwise. The database pool is lazy with no startup ping. Set `HOST` explicitly if a non-loopback bind is required by a future hosting topology.

Verification results (dependency tree, audit, builds, development proxy, SSR, production smoke tests, browser hydration/navigation checks, graceful shutdown, the Step 11 frontend test suite and lint/format gates, Step 11 Group 4 CI and Step 12 Group A foundation verification) are in [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) and [TESTING.md](docs/TESTING.md).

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
- Manual staged Gitleaks scanning was required until the latest revision was confirmed operational by `main` run `50475103887`; any change to that requirement needs an explicit developer decision. CI secret scanning passed on PR #9 (`main` run `50372773068`) and on PR #10 (head check `155744129307`, `main` run `50475103887`, Gitleaks step 3 after checkout). Supertest/E2E tests are not implemented; root-level lint and format gates and the CI workflow are available.
- AI assistance uses free-only models with human supervision; AI-generated reviews are advisory only.
- Never commit secrets, production data, backups or private receipts. Admin routes use `noindex, nofollow` and client-side session redirects, which are not substitutes for server-side authorization on future business APIs.

## License

Proprietary — All Rights Reserved. Copyright (c) 2026 Dhanusha Hasheel. The complete terms are in [LICENSE](LICENSE). Public GitHub visibility is authorized by the business owner and grants no unrestricted right to use, modify or redistribute Visco; third-party components retain their respective licences.
