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
| `@react-router/serve` | 8.5.3 | development | Temporary production-build preview server; retained as a fallback after Express production integration was verified |
| `vite` | 8.4.0 | development | Dev server with HMR and production bundling |
| `tailwindcss` | 4.3.5 | development | CSS-first utility styling |
| `@tailwindcss/vite` | 4.3.5 | development | Supported Tailwind v4 Vite plugin |

Development environment used for installation and verification: Windows, Node.js v24.11.1, npm v11.6.2. `npm ls --depth=0` confirmed exactly these ten direct dependencies at the pinned versions; `npm audit` found 0 vulnerabilities. Optional peers declared via `peerDependenciesMeta` (TypeScript, Wrangler, React type definitions, RSC packages, `fsevents`, platform binaries and optional Vite tooling) were **not** installed, preserving a JavaScript-only application with no TypeScript compiler.

## Implemented backend foundation (Step 09)

The server has an independent npm manifest (`server/package.json` + `server/package-lock.json`); there are **no npm workspaces**. Direct dependencies are pinned exactly and installed from the npm registry:

| Package | Version | Classification | Responsibility |
|---|---|---|---|
| `express` | 5.3.0 | runtime | HTTP server, API routing, scoped JSON parsing, static asset serving |
| `@react-router/express` | 8.5.3 | runtime | Express request-handler adapter for the React Router 8.5.3 server build |

`npm view` verified that `@react-router/express@8.5.3` accepts `express ^4.22.2 || ^5` and peer `react-router 8.5.3`, and declares Node `>=22.22.0`; the installed Node.js v24.11.1 satisfies this. npm installed peer-resolved `react-router@8.5.3` and `react@19.3.1` under `server/node_modules` (`react-dom` is an optional peer and was not installed). A second `react-router@8.5.3` remains under `client/node_modules`; both copies resolve at version 8.5.3, and the production SSR smoke test found no module-resolution failure. Matching versions alone do **not** prove runtime compatibility. `npm audit --omit=dev` reported 0 vulnerabilities. No TypeScript compiler, ORM, authentication package, CORS library or process manager was added at Step 09 (`mysql2` was added in Step 10, below).

## Implemented MySQL foundation (Step 10)

`mysql2@3.26.6` was added to `server/package.json` as an exact pin (MIT licence; Node `>= 8`, compatible with the server's `>=22.22.0` engine). `npm install` added nine packages and `npm audit --omit=dev` reported 0 vulnerabilities. npm installed `@types/node@26.6.12` as a peer of `mysql2`; **no TypeScript compiler and no ORM** were added, and the application remains JavaScript-only. No `dotenv`, migration library or test framework was introduced — Node's built-in `--env-file` and `node:test` are used instead.

| Package | Version | Classification | Responsibility |
|---|---|---|---|
| `mysql2` | 3.26.6 | runtime | Promise-based connection pool, parameterized SQL and statement execution without an ORM |

The server package now exposes `migrate:status` and `migrate:up` scripts. Connection pooling, configuration validation and the migration runner use mocked `node:test` cases; the initial business-schema migration was checked by static parsing. No live MySQL execution is claimed.

| Technology | Purpose and rationale |
|---|---|
| JavaScript | Shared language across client and server |
| React + Vite | Component UI and build tooling — implemented in Step 08 with pinned versions above |
| React Router framework mode | Public SSR for discoverability; implemented with configuration-based routing, public server loaders and a client-oriented admin placeholder |
| Tailwind CSS | Consistent responsive styling — implemented as v4 with the Vite plugin and explicit `@source "../"` after `source(none)` |
| Node.js + Express | Modular REST backend and React Router SSR host; implemented in Step 09 with Express 5 |
| MySQL + mysql2 | Relational integrity, parameterized SQL and transactions without ORM; implemented foundation in Step 10 (pool, validated config, migration runner), with no business repositories or endpoints yet |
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

Visco content is Proprietary — All Rights Reserved, subject to applicable legal rights and GitHub's terms; third-party dependencies retain their respective licenses. Verify compatibility, maintenance status, licenses, commercial usage and costs before adoption. Frontend and backend versions above are adopted; Docker, hosting, private receipt storage, backup storage and SMTP provider remain open. ESLint and Prettier installation is deferred to the dedicated code quality setup stage in Milestone 01 (Step 11) and requires developer approval. No new dependency without approval.

Local verification commands and their actual results are recorded in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md). A built-in `node:test` unit suite exists for Step 10 database foundation code; Vitest, React Testing Library, Supertest, Playwright, ESLint/Prettier and CI/CD remain deferred to Step 11.
