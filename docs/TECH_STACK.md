# Technology stack

## Implemented frontend foundation (Step 08)

The client uses an independent npm manifest (`client/package.json` plus `client/package-lock.json`); there are **no npm workspaces**. Runtime and development dependencies are pinned exactly and were installed from the npm registry:

| Package | Version | Classification | Responsibility |
|---|---|---|---|
| `react` | 19.3.1 | runtime | Component model and UI rendering |
| `react-dom` | 19.3.1 | runtime | DOM rendering and hydration |
| `react-router` | 8.5.3 | runtime | Framework-mode routing, loaders, document/SSR APIs |
| `@react-router/node` | 8.5.3 | runtime | Node platform adapters used by the server build |
| `isbot` | 5.2.4 | runtime | Bot detection used by the default React Router server entry |
| `@react-router/dev` | 8.5.3 | development | Vite plugin and `react-router dev/build` CLI |
| `@react-router/serve` | 8.5.3 | development | **Temporary** production-build verification server; remove when Express takes over in Step 09 |
| `vite` | 8.4.0 | development | Dev server with HMR and production bundling |
| `tailwindcss` | 4.3.5 | development | CSS-first utility styling |
| `@tailwindcss/vite` | 4.3.5 | development | Supported Tailwind v4 Vite plugin |

Development environment used for installation and verification: Windows, Node.js v24.11.1, npm v11.6.2. `npm ls --depth=0` confirmed exactly these ten direct dependencies at the pinned versions; `npm audit` found 0 vulnerabilities. Optional peers declared via `peerDependenciesMeta` (TypeScript, Wrangler, React type definitions, RSC packages, `fsevents`, platform binaries and optional Vite tooling) were **not** installed, preserving a JavaScript-only application with no TypeScript compiler.

| Technology | Purpose and rationale |
|---|---|
| JavaScript | Shared language across client and server |
| React + Vite | Component UI and build tooling — implemented in Step 08 with pinned versions above |
| React Router framework mode | Public SSR for discoverability; implemented with configuration-based routing, public server loaders and a client-oriented admin placeholder |
| Tailwind CSS | Consistent responsive styling — implemented as v4 with the Vite plugin and explicit `@source "../"` after `source(none)` |
| Node.js + Express | Familiar modular REST backend; Express is planned for Step 09 and is **not** implemented |
| MySQL + mysql2 | Relational integrity, parameterized SQL and transactions without ORM |
| Cloudinary | Public equipment media transformations and delivery |
| Git + GitHub | Version control and review; public visibility authorized by the business owner, Proprietary — All Rights Reserved licensing; branch-protection ruleset creation confirmed, configuration reviewed and normal pull request workflow verified through PR #1 (individual restrictions not independently enforcement-tested); mandatory automated CI status checks deferred to Step 11 ([SECURITY.md](SECURITY.md), [ADR-0002](adr/0002-public-github-repository.md)) |
| GitHub Actions | Automated verification and controlled releases; mandatory quality gates and status checks deferred to Step 11 |
| OpenCode | Supervised AI development assistant; free-only models — primary Hy4 flash Free (Default), secondary DeepSeek V4.1 Flash Free. Free-only usage is the approved policy; paid use requires a formal revision or superseding ADR approved by the developer ([ADR-0001](adr/0001-free-only-ai-models.md)) |
| Motion, Lucide React, Recharts | Proposed animations, icons and charts |
| React Hook Form, Zod | Proposed form handling and validation |
| Multer + Cloudinary SDK | Proposed controlled upload integration |
| express-session, MySQL session store, Argon2id, otplib, qrcode, Helmet | Proposed authentication/security libraries |
| Nodemailer | Proposed SMTP integration |
| Vitest, React Testing Library, Supertest, Playwright | Proposed test stack; setup deferred to Step 11 |
| Pino, Sentry, UptimeRobot | Proposed logging, errors and uptime monitoring |

Visco content is Proprietary — All Rights Reserved, subject to applicable legal rights and GitHub's terms; third-party dependencies retain their respective licenses. Verify compatibility, maintenance status, licenses, commercial usage and costs before adoption. Frontend versions above are adopted; backend dependency versions, Docker, hosting, private receipt storage, backup storage and SMTP provider remain open. ESLint and Prettier installation is deferred to the dedicated code quality setup stage in Milestone 01 (Step 11) and requires developer approval. No new dependency without approval.

Local verification commands and their actual results are recorded in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md). Automated tests and CI/CD are deferred to Step 11.
