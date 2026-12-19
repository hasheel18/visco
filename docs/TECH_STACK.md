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

## Frontend unit/component testing (Step 11 Group 2)

A dedicated `client/vitest.config.js` uses Vitest 5.1.2 with jsdom, React Testing Library and a separate setup file for jest-dom matchers. The six new development dependencies are exact-pinned in `client/package.json` and locked in `client/package-lock.json`; no existing dependency or script was changed, and no production dependency was added. `npm ls --depth=0` confirmed exactly 16 direct client dependencies (the original ten plus those below), all at pinned versions; `npm audit` found 0 vulnerabilities.

| Package | Version | Classification | Responsibility |
|---|---|---|---|
| `vitest` | 5.1.2 | development | Frontend unit/component test runner; peers include Vite `^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0` and `jsdom: "*"` |
| `jsdom` | 29.1.1 | development | DOM environment for React component tests; newest line compatible with the installed Node 24.11.1 |
| `@testing-library/react` | 16.3.3 | development | Render React components and query observable UI; peers React/React DOM `^18 \|\| ^19` |
| `@testing-library/dom` | 10.4.2 | development | Shared peer of React Testing Library, jest-dom and user-event, pinned explicitly |
| `@testing-library/jest-dom` | 8.0.0 | development | DOM matchers via its `./vitest` setup entry; peer `vitest >=5 <6` |
| `@testing-library/user-event` | 14.6.15 | development | Realistic user interactions in component tests |

`jsdom@30`/`31` declare `^22.22.2 || ^24.15.0 || >=26.0.0` and are **not** compatible with Node 24.11.1; the pinned 29.1.1 line declares `^20.19.0 || ^22.13.0 || >=24.0.0`. React Router 8.5.3 exports `createRoutesStub` for framework-mode route tests, so no extra React plugin is required: the dedicated config sets only `oxc: { jsx: { runtime: "automatic", development: true } }`, matching React Router's own Vite 8 JSX configuration. Supertest, Playwright and coverage tooling are not implemented and remain deferred; ESLint and Prettier were adopted in Step 11 Group 3.

## Code quality tooling (Step 11 Group 3)

Lint and format tooling is installed **only in a new private root manifest** (`package.json` + `package-lock.json`); `client/` and `server/` manifests, lockfiles and dependencies are unchanged, preserving the independent-manifest, no-workspaces strategy. All six devDependencies are exact-pinned.

| Package | Version | Responsibility |
|---|---|---|
| `eslint` | 9.39.5 | Flat-config linter for JS/JSX in `client/` and JS in `server/` |
| `@eslint/js` | 9.39.5 | `js.configs.recommended` rule set |
| `globals` | 17.15.0 | Browser and Node.js global definitions |
| `eslint-plugin-react` | 7.37.5 | JSX/React rules (`recommended` + `jsx-runtime` flat rules; `react/prop-types` off) |
| `eslint-plugin-react-hooks` | 7.1.1 | `rules-of-hooks` and `exhaustive-deps` |
| `prettier` | 3.10.3 | JS/JSX/JSON formatting via explicit file globs only |

ESLint 9.39.5 is used instead of 10.17.0 because `eslint-plugin-react@7.37.5` peers only up to `eslint ^9.7`. npm reports a non-blocking deprecation notice for the ESLint 9 line. Root scripts: `lint`, `lint:fix`, `format`, `format:check`; formatting is explicitly limited to JS/JSX/JSON (never CSS, Markdown, HTML, SQL or lockfiles). Prettier's `endOfLine: "auto"` matches the repository's `core.autocrlf=true` working tree.

## CI (Step 11 Group 4)

`.github/workflows/ci.yml` is the only workflow. It triggers on `pull_request` and `push` to `main`, uses one `verify` job on `ubuntu-latest` with Node 24, and installs root, `client/` and `server/` dependencies with `npm ci` using an npm cache keyed on all three committed lockfiles — there are no npm workspaces. Third-party actions are pinned to verified immutable commit SHAs with version comments: `actions/checkout@v6.1.0` (`fetch-depth: 0` for Gitleaks history scans), `actions/setup-node@v6.5.0` and `gitleaks/gitleaks-action@v3.0.0`. Checks are `npm run lint` and `npm run format:check` at root, `npm test` and `npm run build` in `client/`, `npm test` in `server/`, and advisory `npm audit` (`continue-on-error: true`) in all three manifests. Gitleaks PR comments, artifact upload and job summary are disabled; token permissions are `contents: read` and `pull-requests: read`; no repository secret is exposed to untrusted PR code. GitHub Dependency Review is deferred by approved deviation and Dependabot alerts are not relied upon; see [DECISIONS.md](DECISIONS.md) and [DEPLOYMENT.md](DEPLOYMENT.md). No CI dependency was added to any package manifest. The earlier workflow revision passed on the PR #9 head and the `main` push (run `50372773068`) with all 15 steps succeeding. PR #10 (`f04b9f7`) completed Step 11 Group 4 by moving Gitleaks to step 3 immediately after checkout and before Node.js setup; PR-head check `155744129307` and `main` run `50475103887` succeeded with all 15 steps. PR #10 is not the Group C closure PR. Required branch-protection status checks are not confirmed as enforced.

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
| Git + GitHub | Version control and review; public visibility authorized by the business owner, Proprietary — All Rights Reserved licensing; branch-protection ruleset creation confirmed, configuration reviewed and normal pull request workflow verified through PR #1 (individual restrictions not independently enforcement-tested); CI workflow added in Step 11 Group 4, required status checks pending ([SECURITY.md](SECURITY.md), [ADR-0002](adr/0002-public-github-repository.md)) |
| GitHub Actions | CI workflow added in Step 11 Group 4: Node 24, SHA-pinned actions, three lockfile installs, lint/format/tests/build, advisory audits and pinned Gitleaks v3; required branch-protection status checks pending |
| OpenCode | Supervised AI development assistant; free-only models — primary Hy4 flash Free (Default), secondary DeepSeek V4.1 Flash Free. Free-only usage is the approved policy; paid use requires a formal revision or superseding ADR approved by the developer ([ADR-0001](adr/0001-free-only-ai-models.md)) |
| Motion, Lucide React, Recharts | Proposed animations, icons and charts |
| React Hook Form, Zod | Proposed form handling and validation |
| Multer + Cloudinary SDK | Proposed controlled upload integration |
| express-session, MySQL session store, Argon2id, otplib, qrcode, Helmet | Proposed authentication/security libraries |
| Nodemailer | Proposed SMTP integration |
| Vitest 5.1.2, React Testing Library 16.3.3, jsdom 29.1.1 | Frontend unit/component test stack adopted in Step 11 Group 2 |
| Supertest, Playwright | Proposed; API integration and browser E2E deferred to later Step 11 groups |
| Pino, Sentry, UptimeRobot | Proposed logging, errors and uptime monitoring |

Visco content is Proprietary — All Rights Reserved, subject to applicable legal rights and GitHub's terms; third-party dependencies retain their respective licenses. Verify compatibility, maintenance status, licenses, commercial usage and costs before adoption. Frontend and backend versions above are adopted; Docker, hosting, private receipt storage, backup storage and SMTP provider remain open. ESLint and Prettier were adopted in Step 11 Group 3 as root-only dev tooling; no client/server dependency was changed. No new dependency without approval.

Local verification commands and their actual results are recorded in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md). A built-in `node:test` unit suite exists for Step 10 database foundation code, and the Vitest/React Testing Library/jsdom frontend suite was added in Step 11 Group 2. Supertest and Playwright remain deferred; ESLint/Prettier tooling was added in Step 11 Group 3 and CI in Step 11 Group 4, with both the PR-head and `main` push checks passing (deployment remains out of scope).
