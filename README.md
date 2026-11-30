# Visco

Construction equipment rental website and internal business management system — **application implementation not started**.

> **Status:** Milestone 01 — Foundation. Step 06 (AI permissions and engineering standards) is complete. Step 07 (application folder structure) is in progress, awaiting developer review. No application code, dependencies, database migrations, automated tests or CI configuration are in place yet. Current status is maintained in [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md).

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

All admin capabilities are planned requirements; no admin functionality has been implemented.

## Technology stack

| Technology | Responsibility | Status |
|---|---|---|
| JavaScript | Shared language across client and server | Approved |
| React + Vite | Component UI and build tooling | Approved |
| React Router framework mode | Public SSR and routing in one React application | Approved; integration details pending validation |
| Tailwind CSS | Consistent responsive styling | Approved |
| Node.js + Express | Modular REST API backend | Approved |
| MySQL + mysql2 | Relational integrity, parameterized SQL and transactions without an ORM | Approved |
| Git + GitHub | Version control, review and protection of `main` | Approved |
| GitHub Actions | Future automated verification and controlled releases | Approved; mandatory checks deferred to Step 11 |
| OpenCode | Supervised AI development assistant under a free-only model policy | Approved |
| Cloudinary | Proposed public equipment media delivery | Proposed; not adopted |
| Motion, Lucide React, Recharts | Proposed animation, icons and charts | Proposed; not adopted |
| React Hook Form, Zod | Proposed form handling and validation | Proposed; not adopted |
| Multer + Cloudinary SDK | Proposed controlled upload integration | Proposed; not adopted |
| express-session, MySQL session store, Argon2id, otplib, qrcode, Helmet | Proposed authentication and security libraries | Proposed; not adopted |
| Nodemailer | Proposed SMTP integration | Proposed; not adopted |
| Vitest, React Testing Library, Supertest, Playwright | Proposed unit, component, API and end-to-end testing | Proposed; setup deferred to Step 11 |
| Pino, Sentry, UptimeRobot | Proposed logging, error reporting and uptime monitoring | Proposed; not adopted |

Exact versions, package management topology, hosting, Docker and external providers remain open. See [TECH_STACK.md](docs/TECH_STACK.md).

## High-level architecture

The target is a three-tier modular monolith in one repository:

- One React application with separate public and admin layout trees; public pages use server-side rendering for discoverability.
- An Express REST API that is authoritative for authentication, permissions, validation and stock calculations.
- Layered backend boundaries: routes and controllers translate HTTP, services own business rules and transactions, repositories own parameterized SQL, and middleware and validators handle cross-cutting checks.
- MySQL for relational data; public media through a provider and private attachments through authenticated, non-public storage.
- Environment-based secrets, separate local/staging/production data and same-origin topology preferred where possible.

SSR integration, deployment topology and physical schema are still being validated in the foundation steps. [ARCHITECTURE.md](docs/ARCHITECTURE.md) is authoritative for topology and trust boundaries.

## Repository structure

```text
visco/
├── AGENTS.md                  Agent instructions and approval rules
├── LICENSE                    Proprietary licence text
├── README.md                  This overview
├── .gitignore                 Ignored secrets, outputs and local data
├── opencode.json              Local tool permission guidance
├── docs/                      Authoritative project documentation
├── client/                    Single React application (public + admin)
│   ├── app/
│   │   ├── routes/            Route modules
│   │   ├── components/        Shared presentation code
│   │   ├── lib/               Client-only helpers
│   │   └── styles/            Styling entry and design tokens
│   ├── public/                Static assets
│   └── tests/                 Client unit and component tests
├── server/                    Express modular monolith
│   ├── src/
│   │   ├── config/            Validated configuration and constants
│   │   ├── db/                Pool, transactions and health checks
│   │   ├── middleware/        Cross-cutting HTTP checks
│   │   ├── validators/        Request validation
│   │   ├── routes/            Versioned route definitions
│   │   ├── controllers/       HTTP translation
│   │   ├── services/          Business rules and transactions
│   │   └── repositories/      Parameterized SQL
│   └── tests/
│       ├── unit/              Server unit tests
│       └── integration/       API integration tests
├── database/
│   ├── migrations/            Versioned, forward-safe schema changes
│   └── seeds/                 Synthetic development data
└── tests/
    ├── e2e/                   End-to-end specifications
    ├── fixtures/              Shared synthetic fixtures
    └── support/               Cross-layer test helpers
```

Each leaf directory currently contains an empty `.gitkeep` placeholder so the structure is trackable in Git. No package manifests, source files, migrations, test specifications or CI configuration have been created.

## Documentation index

| Document | Purpose |
|---|---|
| [PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) | Business purpose and goals |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | Functional requirements, business rules and exclusions |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Topology and trust boundaries |
| [TECH_STACK.md](docs/TECH_STACK.md) | Approved and proposed technologies |
| [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | Conceptual data model and integrity requirements |
| [ENGINEERING_STANDARDS.md](docs/ENGINEERING_STANDARDS.md) | Conventions, Git workflow, gates and DoR/DoD |
| [SECURITY.md](docs/SECURITY.md) | Authoritative security controls and repository security record |
| [TESTING.md](docs/TESTING.md) | Testing strategy and critical scenarios |
| [ROADMAP.md](docs/ROADMAP.md) | Milestones and release checkpoints |
| [DECISIONS.md](docs/DECISIONS.md) | Decision register and ADR index |
| [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Live status, task log and technical debt |
| [UI_UX_GUIDELINES.md](docs/UI_UX_GUIDELINES.md) | Interface guidance |

## Development workflow

- Read [AGENTS.md](AGENTS.md) before any work. Plans require explicit approval before edits.
- No dependency installation, schema change, Git operation or deployment without explicit developer approval.
- Work proceeds in small, reviewable vertical slices with developer self-review and explicit approval; this is not independent peer review.
- Staged secret scanning is a mandatory manual gate until automated CI integration; automated quality gates and status checks are deferred to Step 11.
- AI assistance uses free-only models with human supervision; AI-generated reviews are advisory only.
- Never commit secrets, production data, backups or private receipts. No install or run commands are documented here because the toolchain is not yet selected or verified.

## License

Proprietary — All Rights Reserved. Copyright (c) 2026 Dhanusha Hasheel. The complete terms are in [LICENSE](LICENSE). Public GitHub visibility is authorized by the business owner and grants no unrestricted right to use, modify or redistribute Visco; third-party components retain their respective licences.
