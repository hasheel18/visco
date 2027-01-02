# Development progress

Status: planning complete; React/React Router/Tailwind frontend foundation, Express 5 backend foundation and the MySQL database foundation are implemented and verified locally with mocked/static checks. Database DDL was not executed against a MySQL server. A frontend Vitest/React Testing Library unit/component suite was added in Step 11 Group 2; a GitHub Actions CI workflow was added in Step 11 Group 4. PR #9 (`5a8a171`) merged the workflow and PR #10 (`f04b9f7`) completed Step 11 Group 4 by moving Gitleaks immediately after checkout; PR #10 is not the Group C closure PR. Step 12 Group A verification passed locally and on GitHub. Milestone 01 closure documented in Step 12 Group C; documentation closure prepared in the working tree; integration pending review and approval. Milestone 02 Authentication groups G1–G8 (migrations/transaction helper, security configuration, cryptography primitives, session foundation, repositories/throttling, auth endpoints/CSRF, production composition, integration tests, documentation, active-administrator session revalidation with bounded lazy revocation, first-admin CLI, atomic TOTP enrollment and protected admin UI) are implemented and committed on `integration/m2-1` through `7a06b566` and verified locally with mocked/static checks (261/261 server tests, 9/9 client tests). By owner-approved scope decision, recovery codes/password reset, admin account management and audit foundation (`audit_logs`) are moved out of Milestone 02 to later milestones. Supertest API integration tests and browser E2E are not implemented and remain deferred. This document does not claim production readiness.

Current milestone: 03 — Equipment (G1, G2-A, G2-B, G2-C, G2-D and M3-UI-1 implemented on `integration/m3-equipment-management`; M3-UI-1 pending developer self-review and explicit approval; Milestone 03 is **not** closed — specification/media/featured admin screens, public reads, verified metadata removal and later slices remain, and M3 is **not** production-ready). Previously recorded status: 02 — Authentication (G1–G8 implemented and committed on `integration/m2-1` through `7a06b566`, pending developer self-review, explicit approval and integration-branch PR to `main`; M2 scope closed by owner decision, milestone closure documentation synchronized); Milestone 01 closure documented in Step 12 Group C (documentation closure prepared in the working tree; integration pending review and approval).

## Milestone 01 checklist

1. **Verify project directory** — Completed.
2. **Verify development tools** — Completed for installed tool versions; compatibility and connectivity validation remain pending.
3. **Configure Git and GitHub** — Initial setup completed according to developer confirmation. Business authorization, licensing and preliminary repository inspection completed; branch-protection ruleset creation confirmed. Ruleset configuration reviewed and normal pull request workflow verified through the first pull request (#1); individual branch-protection restrictions have **not** been independently enforcement-tested. A CI workflow was added in Step 11 Group 4; making it a required branch-protection status check remains a pending admin action.
4. **Configure OpenCode** — Completed.
5. **Evaluate and select free AI models** — Preliminary evaluation completed.
6. **Finalize AI permissions and engineering standards** — **Completed** (developer-confirmed; results recorded below).
7. **Initialize application folder structure** — **Completed** (developer-approved and verified; results recorded below).
8. **Set up React frontend and SSR** — **Completed**, including Git integration: squash-merged as `33874ea Establish React frontend and SSR foundation (#3)` on `main`.
9. **Set up Express backend** — **Completed**; squash-merged as `d49fc50 Merge pull request #4 from hasheel18/feat/express-backend-foundation` on `main`.
10. **Configure MySQL and migrations** — Implementation, mocked/static verification and Git integration **complete** (Step 10; PR #5, merge `1e48f14`). No live MySQL execution or integration test.
11. **Configure testing and code quality** — ESLint and Prettier **completed** in Step 11 Group 3 (root tooling only; client/server manifests unchanged). CI was added in Step 11 Group 4 and verified through PR #9. Supertest API integration and browser E2E are not implemented and remain deferred.
12. **Verify and commit project foundation** — Milestone 01 closure documented in Step 12 Group C; documentation closure prepared in the working tree; integration pending review and approval. PR #9 (`5a8a171`) merged the CI workflow and PR #10 (`f04b9f7`) completed Step 11 Group 4; both CI revisions passed on GitHub. Limitations remain recorded below.

## OpenCode permission tests (completed, developer-reported)

Five permission tests were completed. These are the only tests recorded as verified:

| Test | Result |
|---|---|
| Reading project documentation | Allowed |
| Creating or modifying a test file | Approval requested; rejected; no file created |
| Executing a harmless terminal command | Approval requested; rejected |
| Reading a dummy environment file | Denied |
| Reading a dummy file outside the project directory | Denied |

Temporary test files were removed according to developer confirmation. `.pem`/`.key` read rules, Git push restrictions and alternative tool access paths were **not** independently tested. The `opencode.json` permission configuration is guidance, not a complete security sandbox.

## AI model evaluation (preliminary)

Primary model: **Hy4 flash Free (Default)**. Secondary model: **DeepSeek V4.1 Flash Free**. Free-only AI model usage is the approved policy; paid model usage requires a formal revision or superseding ADR approved by the developer.

Human-supervised AI-assisted review scores (qualitative observations, **not** execution-tested benchmarks — evaluation code and tests were not executed):

| Model | Backend | Frontend | Debugging | Combined |
|---|---|---|---|---|
| Hy4 flash Free | 91.1% | 87.8% | 86.7% | 88.5% |
| DeepSeek V4.1 Flash Free | 94.4% | — | — | — |

DeepSeek's remaining evaluation was discontinued due to slow responses. Provider privacy and long-term free usage reliability remain unverified. These scores are not performance guarantees. Decision and rationale: [ADR-0001](adr/0001-free-only-ai-models.md).

## Repository

GitHub repository visibility: **public**, authorized by the developer as business owner. Visco content is **Proprietary — All Rights Reserved**, subject to applicable legal rights, GitHub's terms and existing third-party licenses; public visibility grants no unrestricted reuse or redistribution rights. A root `LICENSE` file has been created with the approved proprietary text; copyright holder: **Dhanusha Hasheel**. License creation: completed.

Preliminary repository inspection (developer-reported, **not** a comprehensive secret scan): local Git history filename inspection found only the expected documentation files and `.gitignore`; Git ignore rules were reviewed; preliminary credential-pattern inspections of `HEAD` and of the working directory returned no matches. These checks do not guarantee the repository is free of secrets.

Branch-protection ruleset creation is confirmed. Intended rules: require pull requests, restrict deletions, block force pushes, zero required approvals for solo development, conversation resolution and no bypass actors. The configuration was reviewed and the normal pull request workflow verified through the first pull request (#1, squash-merged as `b395896`); individual branch-protection restrictions have **not** been independently enforcement-tested. A CI workflow ran successfully on the PR #9 head and on `main` in Step 11 Group 4, but required branch-protection status checks are **not confirmed as enforced**. Enabled, disabled and deferred GitHub security features are recorded authoritatively in [SECURITY.md](SECURITY.md); rationale in [ADR-0002](adr/0002-public-github-repository.md).

## Secret scanning (completed, developer-reported)

The developer installed **Gitleaks v8.30.1** via WinGet as a local development security tool; it is **not** an application dependency and is not part of CI. Commands and actual results:

| Scan | Command | Scope / timing | Result |
|---|---|---|---|
| Git history | `gitleaks git --redact --verbose --log-opts="--all" .` | 1 commit; 26,118 bytes; 261 ms | No leaks found |
| Working directory | `gitleaks dir --redact --verbose .` | 59,877 bytes; 22.2 ms | No leaks found |

These dedicated scans are distinct from the preliminary pattern inspection recorded above. They do not guarantee the repository is free of secrets. Staged Gitleaks scans passed according to developer confirmation; manual staged Gitleaks scanning was required until the latest workflow revision was confirmed operational by `main` run `50475103887` (the earlier CI secret scan passed on PR #9 and `main`; PR #10 (`f04b9f7`) completed Step 11 Group 4 and was verified by that run). Any change to that requirement needs an explicit developer decision. Authoritative security record: [SECURITY.md](SECURITY.md).

## Step 06 validation and integration results (completed, developer-confirmed)

| Item | Actual result |
|---|---|
| Pull request #1 | Squash-merged into `main` as `b395896` |
| Local/remote synchronization | Local `main` synchronized with `origin/main`; clean working directory verified after synchronization |
| Content equality | Content equality between `main` and the documentation branch verified |
| Branch cleanup | Local and remote documentation branches deleted (developer-confirmed) |
| Branch protection | GitHub branch-protection configuration reviewed; normal pull request workflow verified successfully |
| Secret scanning | Staged Gitleaks scans passed (developer-confirmed) |

Branch protection configuration review is distinct from independently tested enforcement: individual restrictions have **not** been independently enforcement-tested. Staged Gitleaks scans are not a guarantee that the repository is free of secrets.

Approved deviation: the merged commit title for `b395896` did not follow Conventional Commits exactly. Existing Git history is preserved; the standard applies to future commits.

## Step 07 implementation results (historical verification record; completed, developer-verified)

This section records observations at the time of Step 07. It is **not** a statement of current repository status; current status is recorded under "Current task and next step" below.

| Item | Actual result |
|---|---|
| Approved structure | Created the agreed `client/`, `server/`, `database/` and `tests/` boundaries with their leaf directories; no other directories were created |
| Placeholders | All **21** approved leaf directories contain an empty `.gitkeep`; verified present, empty and **eligible for Git tracking** (no `.gitignore` rule excludes them) |
| README | Root `README.md` redesigned with current status, planned public/admin features, technology table, architecture overview, repository tree, documentation index, workflow and licence information; no installation commands, version numbers or deployment claims |
| README review | Final read-only **10-point review passed**: heading organisation, table formatting, planned-feature labelling, technology and architecture consistency, repository tree accuracy, link resolution, licence consistency, status consistency and absence of unverified setup/deployment/version claims; **no necessary corrections identified** |
| TECH_STACK.md | Corrected only the outdated branch-protection verification statement to align with [SECURITY.md](SECURITY.md) and the Step 06 results; all other content preserved |
| Scope exclusions | **No** application source code, dependencies, package manifests, lockfiles, migrations, test specifications or CI configuration were introduced; `.gitignore`, `AGENTS.md`, `LICENSE` and `opencode.json` were not modified |
| Tests | **Not applicable** — structural/documentation-only task; no test commands were run or claimed as passed |

Verification was read-only: directory listings, `.gitkeep` inventory and emptiness checks, document reads and link-target inspection. At the time of Step 07 verification no Git commit had been made for those placeholders; they have since been committed (developer-confirmed). These statements record the historical state, not current Git status.

Step 07 note: at the time of that step, route conventions, SSR/Express topology and package management were undecided. Step 08 subsequently approved and implemented configuration-based routing, local SSR verification and independent client/server manifests; Express integration topology and cross-package dependency resolution remain open (see Step 08 results below). All Step 06 completion records and outstanding risks (untested individual branch-protection restrictions, staged secret-scanning manual gate, deferred CI gates, provider privacy and other pending decisions) remain unchanged.

## Step 08 implementation and verification results (implementation, verification, documentation review and Git integration complete)

### Implemented frontend foundation

| Area | Actual result |
|---|---|
| Package strategy | Independent `client/package.json` and `client/package-lock.json`; **no npm workspaces**. Exact pinned versions, `private: true`, `type: module`. See [TECH_STACK.md](TECH_STACK.md) for versions and responsibilities. |
| Routing and rendering | React Router framework mode with configuration-based `app/routes.js`; public home at `/` uses a server `loader`, admin placeholder at `/admin` uses `clientLoader` + `HydrateFallback`. Global SSR remains enabled; no SPA mode. |
| Files | `client/vite.config.js`, `client/app/root.jsx`, `client/app/routes.js`, `client/app/{layouts/public,layouts/admin,routes/public/home,routes/admin/dashboard}.jsx`, `client/app/styles/app.css`, `client/public/favicon.svg`, `client/package.json`, `client/package-lock.json`. |
| Styling | Tailwind CSS v4 via `@tailwindcss/vite`; `app.css` uses `@import "tailwindcss" source(none);` plus `@source "../"` (scans all of `client/app/`, including future routes/layouts/components). No legacy `tailwind.config.js` or PostCSS config. |
| Temporary items | `client/public/favicon.svg` is a temporary V/blue `#2563EB` foundation favicon, not final brand identity. `@react-router/serve@8.5.3` was a temporary devDependency for production-build preview; it was retained after Step 09 as a fallback because Express production serving was verified independently. |

### Commands used locally (for future reference; no install now)

Run from `client/`. Development binds to localhost via `server.host` in `vite.config.js` and the `--host 127.0.0.1` flag:

| Command | Purpose |
|---|---|
| `npm ci` | Reproducible install from the committed lockfile |
| `npm run dev` | Local development server at `http://127.0.0.1:5173` |
| `npm run build` | Client + SSR build into `client/build/` |
| `npm run preview` | Local production SSR preview via `react-router-serve`; set `HOST=127.0.0.1` in the shell first (PowerShell: `$env:HOST = "127.0.0.1"; npm run preview`), otherwise that server listens on all interfaces |

The unauthenticated admin placeholder is local-only; client rendering and `noindex, nofollow` metadata are **not** access controls and must not be deployed publicly.

### Tool-observed results (executed and recorded)

| Check | Actual result |
|---|---|
| `npm ls --depth=0` | Exactly the 10 approved direct dependencies at pinned versions; no missing/invalid/extraneous entries |
| `npm ls --all` | Exit 0; 57 `UNMET OPTIONAL DEPENDENCY` entries only (optional peers/platform binaries); 0 non-optional problems |
| `npm audit` (working tree and isolated copy) | `found 0 vulnerabilities`; no fixes applied |
| `npm ci` in isolated copy | `added 173 packages, audited 180 packages`; 0 vulnerabilities |
| `npm run build` (working tree and isolated copy) | Client and SSR environments built successfully; `build/client/assets/` and `build/server/index.js` generated |
| Isolated reproducibility | CSS discrepancy found: automatic detection scanned `node_modules/tailwindcss/dist/lib.*`, producing 47.59 kB / 537 selectors vs 8.15 kB / 37 selectors. Explicit `source(none)` + `@source "../"` produced identical CSS size (8,154 bytes), SHA-256 (`C7CAC5C043A8A95147C241644FCED6A448AF7899459BD3F54181DD305EAB0E1A`), selector set (37) and required utilities in both builds. Only the CSS artifact was compared; **byte-identical reproducibility of all build artifacts is not claimed**. |
| Package integrity | `client/package.json` SHA-256 `818823A3C6396B74D0E0724BF09780BB87F6B5531B46FD4B2EFEAC313F86D8DA` and `client/package-lock.json` SHA-256 `ECE7549FAE1E64C2CCBBB43CB90ACC34ECF4DC9D6BF5236623CF88A264A93D8D` unchanged throughout verification |
| Favicon build | `favicon.svg` copied to `build/client/`; SSR document references `/favicon.svg` |
| Temporary directory | `tmp/step-08-9-4-repro` verified and deleted after approval; parent `tmp/` and original `client/node_modules`/`client/build` left intact |

### Developer-confirmed manual checks (not independently re-executed)

Public SSR, admin client rendering, hydration, direct refresh, client-side navigation and smoke tests were verified successfully by the developer. A browser `/favicon.ico` 404 was observed and resolved by declaring `/favicon.svg` in the root document; no ICO tool or dependency was introduced. A direct manual request to `/favicon.ico` still has no matching asset.

### Security and integration limitations

- Admin is an unauthenticated development placeholder: no authentication, authorization, API, database or stored credentials. Client rendering and `noindex` are not security controls.
- Express integration was unresolved at Step 08; it was implemented and smoke-tested in Step 09 (see below). The client build output is resolved from `client/build` using absolute paths, and two identical `react-router@8.5.3` copies remain a documented integration risk rather than a proven runtime failure.
- Automated tests, ESLint/Prettier and CI/CD were adopted in Step 11 Groups 1–4; Supertest API integration and browser E2E are not implemented. No full production readiness, comprehensive accessibility compliance or complete security verification is claimed.
- Staged secret scanning remains a manual gate; individual branch-protection restrictions are untested; hosting topology, API contract, physical schema, auth design and external providers remain unresolved.

The Step 08 documentation review was developer-approved subject to final corrections. Git integration is complete: the frontend foundation was squash-merged as `33874ea Establish React frontend and SSR foundation (#3)` on `main`, verified as an ancestor of the current branch.

## Step 09 implementation and verification results (implementation, integration testing and Git integration complete)

Approved scope: independent Express 5 server package, liveness-only `GET /api/health`, separate Vite/Express development servers with an `/api` proxy, production Express serving API/static assets/React Router SSR from the existing client build, no database/authentication/business endpoints, no CORS and no deployment assumptions.

| Area | Actual result |
|---|---|
| Dependencies | Created `server/package.json` and `server/package-lock.json` with exact pinned direct dependencies `express@5.3.0` and `@react-router/express@8.5.3`; `engines.node >=22.22.0`. npm peer-resolved `react-router@8.5.3` and `react@19.3.1` under `server/node_modules`; `react-dom` was not installed because it is an optional peer. `npm audit --omit=dev` found 0 vulnerabilities. `npm view` confirmed adapter peer support for Express `^4.22.2 || ^5` and exact React Router 8.5.3; runtime Node.js v24.11.1 satisfies all declared engines. |
| Files | Created `server/src/app.js`, `server/src/server.js`, `server/src/config/index.js`, `server/src/controllers/health.js`, `server/src/routes/api.js` and `server/src/middleware/errors.js`. Added a `/api` proxy to `client/vite.config.js` and a `dev:api` script to `client/package.json`. No new empty business-layer files were created; `db/`, `services/`, `repositories/` and `validators/` remain approved placeholders. |
| Health and API | `GET /api/health` returns 200 JSON with `service`, `status`, `environment` and `timestamp` only; no database or dependency claim. Unknown API routes return JSON 404; malformed JSON returns JSON 400 `INVALID_JSON`; oversized JSON is mapped to 413. `X-Powered-By` is disabled. JSON parsing is scoped to `/api` so React Router action request streams are untouched. |
| Development | Express listens on `127.0.0.1:3001`; Vite remains on `127.0.0.1:5173`. Direct and proxied `/api/health` both returned 200; direct and proxied unknown API routes both returned JSON 404. Public SSR and the admin placeholder HTML were unchanged apart from the proxy configuration. |
| Production | Built the client, then launched `NODE_ENV=production PORT=3020 node server/src/server.js` from the repository root. Express resolved `client/build/` absolutely, served API first, static assets and favicon, then React Router SSR via `@react-router/express`. Public SSR marker, admin `noindex, nofollow` and client-loader asset, immutable JS assets, CSS and favicon were verified. Unknown API paths returned JSON 404; unknown non-API paths returned React Router HTML 404. |
| Dependency resolution | Two physical `react-router@8.5.3` copies remain (`client/node_modules` and `server/node_modules`). Both resolved at the same version and both SSR/dev smoke tests succeeded without module-resolution failure. Matching versions are not treated as proof of runtime compatibility; the duplicate-instance risk is reduced but not eliminated. |
| Graceful shutdown | `startServer()` returns a `shutdown()` function; a direct invocation logged shutdown start/completion and left `server.listening === false`. A Windows `process.kill(..., "SIGINT")` attempt terminated the process before the handler could log, so OS signal delivery remains unverified on this platform. |
| Temporary artifacts | Three smoke scripts were created under ignored `tmp/`, executed, and deleted; no test framework was added and no existing build output was removed except by the normal client rebuild. |

Detailed commands and results are in [TESTING.md](TESTING.md). Group C development integration and Group D production integration were completed with the documented commands: health and 404 contracts, Vite proxy, public SSR, admin hydration and navigation, immutable static assets and favicon, and safe error responses were verified. Browser hydration, navigation and console cleanliness were checked independently with headless Chrome in both modes; `/` and `/admin` produced no browser console errors. React Router's own production server-console log for unknown non-API paths includes stack frames with absolute file paths; the HTTP response contains no stack trace, path or secret. This framework console logging is an accepted observation, not a blocker, and no source change was made. No commit, push, pull request or deployment was performed.

## Step 10 implementation and verification results (implementation, mocked/static verification and Git integration complete)

Approved scope: MySQL foundation only — validated DB configuration and secret isolation, lazy `mysql2/promise` pool with graceful shutdown, a custom versioned migration runner with ledger/checksums/advisory lock/DIRTY detection, the 24-table initial business migration, and `node:test` unit coverage. No authentication, business endpoints, repositories, services, inventory, finance workflows, seeds or new dependencies beyond `mysql2`.

| Group | Actual result |
|---|---|
| A — Config & secrets | Added `loadDbConfig()` separately from `loadConfig()` so secrets are never in `app.locals.config`; `server/.env.example` holds placeholders only; production requires a password and `NODE_ENV=test` requires a `_test` database name; 10 tests pass. |
| B — Pool & dependency | Pinned `mysql2@3.26.6` exactly; `npm install` added 9 packages, `npm audit --omit=dev` found 0 vulnerabilities; `createDbPool()` is lazy and injectable; `ping()`, `closePool()` and shutdown wiring added; 11 tests pass. |
| C — Migration runner | Ordered up/down discovery, SHA-256 checksums, `schema_migrations` ledger and `schema_migrations_state`, `visco_migrations` advisory lock, MySQL ≥8.0.16 validation, DIRTY and interrupted-marker detection, no automatic rerun/rollback/repair; 22 tests pass. |
| C correction | In-progress marker persisted before DDL, cleared only after the ledger insert; abandoned marker marks DIRTY and blocks later runs; 5 additional tests pass. |
| D — Business schema | `database/migrations/0001_initial_business_schema.up.sql` defines exactly 24 tables, 23 foreign keys, all `RESTRICT`/`SET NULL`, typed-spec and boolean CHECKs, generated-column expense guard, approved precision; static validator passed; no `.down.sql`. |
| E — Documentation | Eight documentation files updated; final commands and results recorded below and in [TESTING.md](TESTING.md). |

Key commands and results: `node --test` on the three Step 10 test files → **47 tests, 47 pass, 0 fail**; static SQL validator → 24 tables / 24 statements / 23 FKs; `node --check` on backend sources and tests → exit 0; `npm ls --depth=0` → `express@5.3.0`, `@react-router/express@8.5.3`, `mysql2@3.26.6`; `npm audit --omit=dev` and `npm audit` → 0 vulnerabilities; loopback health check → 200 liveness JSON and clean shutdown. Final Group E commands, including Gitleaks results and the changed-file count, are recorded below.

Verified limitations: no MySQL server was contacted, no migration was executed, and server version/locking/recovery behavior is covered only by mocks and static inspection. The `node --test tests/unit/` directory form is unsupported on Node v24.11.1; explicit file paths are required. Step 09 Git integration is complete in merge commit `d49fc50`; Step 10 Git integration was completed through PR #5 (merge `1e48f14`).

### Group E final verification (2026-12-15) — actual results

| Check | Command | Actual result |
|---|---|---|
| Syntax | `node --check` on 9 backend sources and 3 Step 10 test files | Exit 0, no output |
| Unit suite | `node --test tests/unit/db-config.test.js tests/unit/db-pool.test.js tests/unit/migrations.test.js` from `server/` | 47 tests, 47 pass, 0 fail (246.2 ms) |
| Dependency tree | `npm ls --depth=0`; `npm ls mysql2 --all` from `server/` | `express@5.3.0`, `@react-router/express@8.5.3`, `mysql2@3.26.6`; no other direct packages |
| Dependency audit | `npm audit --omit=dev`; `npm audit` from `server/` | Both reported `found 0 vulnerabilities`; no fixes applied |
| Secret scan — history | `gitleaks git --redact --verbose --log-opts="--all" .` from repository root | 5 commits scanned, ~302.05 KB in 209 ms; **no leaks found** |
| Secret scan — working tree | `gitleaks dir --redact --verbose .` from repository root | ~609.45 KB in 307 ms; **no leaks found** |
| Health and shutdown | Loopback `startServer()` + `fetch /api/health` + `shutdown()` from `server/` | 200 liveness JSON unchanged; shutdown completed; `server.listening === false` |
| Working tree | `git status --short`, `git diff --stat` | 20 changed files total (12 implementation + 8 documentation), exactly the PR cap; no unrelated paths |
| Secret files | `git check-ignore -v server/.env.example`; `git check-ignore -v server/.env` | Example matched by negation rule `!.env.example` (trackable); real `.env` matched by `.env` (ignored) |

Git emitted a benign `LF will be replaced by CRLF` normalization warning for `docs/DATABASE_DESIGN.md`; no content problem was identified. No database was contacted, no migration was run, and no Git write operation was performed during verification.

## Step 11 Group 2 implementation and verification results (implementation, local verification and Git integration complete; PR #7 open)

Approved scope: the exact 11 files from the Group 2 inspection — the six exact-pinned test devDependencies and `test`/`test:watch` scripts in `client/package.json`, the updated lockfile, `client/vitest.config.js`, `client/tests/setup.js`, two route test files, and five documentation updates. No application source, backend file, dependency script or architecture was changed; no branch, commit, push or PR was created during implementation and local verification. Git integration is recorded under "Current task and next step" below.

| Check | Command / context | Actual result |
|---|---|---|
| Lockfile and install | `npm install` in `client/` | Added 74 packages, audited 254; `found 0 vulnerabilities` |
| Reproducible install | `npm ci` in `client/` | Added 247 packages, audited 254; `found 0 vulnerabilities` |
| Frontend suite | `npm test` in `client/` | **6 tests passed, 0 failed** across 2 files (Vitest 5.1.2, 1.86 s) |
| Build | `npm run build` in `client/` | Client 108 modules and SSR 10 modules built successfully; 8.15 kB CSS; outputs regenerated |
| Audit | `npm audit` in `client/` | `found 0 vulnerabilities`; no fixes applied |
| Direct dependencies | `npm ls --depth=0` in `client/` | 16 exact-pinned direct dependencies: the original 10 plus `vitest@5.1.2`, `jsdom@29.1.1`, `@testing-library/react@16.3.3`, `@testing-library/dom@10.4.2`, `@testing-library/jest-dom@8.0.0`, `@testing-library/user-event@14.6.15` |
| Whitespace | `git diff --check` from repository root | Exit 0, no output |

Findings and deviations from the initial draft: `createRoutesStub` initialises asynchronously when the stub routes have loaders, so all rendering assertions use `findBy*` queries; this removed the transient `act(...)` warnings and the initial-hydration fallback warning. No test content or scope was changed beyond that adjustment. React Router's `createRoutesStub` ignores `clientLoader`, so admin rendering uses equivalent synthetic loader data while the real `clientLoader()` is asserted directly. Full hydration, SSR, API integration and browser E2E remain untested here. Node 24.11.1 restricts jsdom to the 29.x line; 30/31 require Node >=24.15.

## Step 11 Group 3 implementation and verification results (implementation, local verification and Git integration complete — PR #8, `a521c41`)

Approved scope: a private root tooling manifest with six exact-pinned devDependencies, a dedicated root flat ESLint config, `.prettierrc.json`, `.prettierignore`, and four documentation updates. No `client/` or `server/` package manifest, lockfile or architecture was changed; no application behavior was changed. Mechanical Prettier rewrites were confined to the approved JS/JSX/JSON scope.

| Check | Command / context | Actual result |
|---|---|---|
| Install | `npm install` at root | Added 246 packages, audited 247; `found 0 vulnerabilities`; expected `npm warn deprecated eslint@9.39.5` notice |
| Reproducible install | `npm ci` at root | Added 246 packages, audited 247; `found 0 vulnerabilities` |
| Dependency audit | `npm audit` at root | `found 0 vulnerabilities`; no fixes applied |
| Lint | `npm run lint` at root → `eslint client server` | Exit 0, zero errors and zero warnings; no `eslint-disable` comments added |
| Format | `npm run format` then `npm run format:check` at root | Initial check flagged 30 in-scope files; `format` rewrote 11; final check: "All matched files use Prettier code style!" |
| Frontend suite | `npm test` in `client/` | 2 files passed, 6 tests passed, 0 failed |
| Frontend build | `npm run build` in `client/` | Client 108 modules and SSR 10 modules built successfully; 8.15 kB CSS |
| Backend suite | `npm test` in `server/` | 71 tests, 71 pass, 0 fail (15 suites) |
| Whitespace | `git diff --check` from repository root | Exit 0, no output |

Configuration: root `eslint.config.js` uses `js.configs.recommended`, browser globals plus `eslint-plugin-react` (`recommended` + `jsx-runtime` flat rules, `react/prop-types` off) and `eslint-plugin-react-hooks` (`rules-of-hooks` error, `exhaustive-deps` warn) for `client/**/*.{js,jsx}`, Vitest test globals for `client/tests/**`, and `globals.node` for `server/**/*.js`; generated directories are ignored. Prettier uses `singleQuote: false`, `trailingComma: "all"` and `endOfLine: "auto"` — the last setting was required because `core.autocrlf=true` produces CRLF working files while Prettier's default `lf` would otherwise fail every check and convert all files. `format`/`format:check` use explicit JS/JSX/JSON globs only; CSS, Markdown, HTML, SQL and lockfiles are excluded.

ESLint 9.39.5 was chosen over 10.17.0 because `eslint-plugin-react@7.37.5` declares peer `eslint ^3 … ^9.7` and does not support ESLint 10. `npm install`/`npm ci` emit a non-blocking deprecation notice for the ESLint 9 line. No genuine defects were found; the 11 rewritten files contain only mechanical wrapping/line-break changes (198 insertions, 82 deletions), concentrated in `server/tests/unit/migrations.test.js` (122/45) and `server/src/db/migrations.js` (17/11). `docs/TESTING.md` was intentionally not changed: its ESLint/Prettier statements are accurate historical records for Step 08 and Group 2; quality-gate results are recorded here.

## Step 11 Group 4 implementation and verification results (implementation, local verification and Git integration complete — PR #9, `5a8a171`)

Approved scope: one new GitHub Actions workflow (`.github/workflows/ci.yml`) and documentation updates only. No application code, dependency, manifest, migration or database change; no deployment, publishing, Playwright, CodeQL or Dependabot workflow. Implemented on `feature/ci-workflow`; Git integration was completed through PR #9, merged as `5a8a171` on `main`.

Workflow: `pull_request` and `push` on `main`, not `pull_request_target`; one `verify` job on `ubuntu-latest` using Node 24. Actions pinned to verified immutable commit SHAs with version comments: `actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0` (`fetch-depth: 0` for Gitleaks history scanning), `actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0` (npm cache keyed on all three lockfiles), and `gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e # v3.0.0`. Permissions are `contents: read` and `pull-requests: read` only; PR comments, artifact upload and job summary are disabled for Gitleaks; the only secret reference is the read-scoped `secrets.GITHUB_TOKEN`. Each `npm audit` is non-gating (`continue-on-error: true`) in root, `client/` and `server/`. No service container, live MySQL or production credential is used.

| Check | Command / context | Actual result |
|---|---|---|
| Actions schema validation | `actionlint v1.7.12` (downloaded to the approved temp folder; published SHA-256 `6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9` verified locally) on `.github/workflows/ci.yml` | Exit 0, no errors or warnings |
| YAML 1.2 structural check | Local `js-yaml@4.3.3` script (deleted after use) | 16/16 assertions passed, including `on` as a string key, both triggers, minimal permissions, three pinned SHAs, `fetch-depth: 0`, three lockfiles, three advisory audits and Gitleaks comment disabling |
| Lockfile reproducibility | `npm ci --dry-run` at root, in `client/` and in `server/` | Exit 0 for all three; no real install performed |
| Lint | `npm run lint` at root | Exit 0, zero errors and zero warnings |
| Format | `npm run format:check` at root | "All matched files use Prettier code style!", exit 0 |
| Frontend tests | `npm test` in `client/` | 2 test files, 6 tests passed, 0 failed (38.39 s wall time) |
| Frontend build | `npm run build` in `client/` | Client 108 modules and SSR 10 modules built; 8.15 kB CSS |
| Backend tests | `npm test` in `server/` | 71 tests, 15 suites, 71 pass, 0 fail |
| Dependency audits | `npm audit` at root, in `client/` and in `server/` | `found 0 vulnerabilities` in all three; advisory steps, no fixes applied |

Limitations and deviations: the workflow was unverified on GitHub at implementation time; it subsequently ran successfully on the PR #9 head and the `main` push (see Step 12 Group A below), all 15 steps succeeding. Required branch-protection status checks are **not confirmed as enforced** and need a separate approved admin action. GitHub Dependency Review is deliberately deferred — an **approved deviation** from `ENGINEERING_STANDARDS.md` §10 and `DEPLOYMENT.md`, recorded in `DECISIONS.md`. CI does not rely on Dependabot alerts as a confirmed control. No live MySQL, migration execution, browser E2E, deployment or production data was involved.

## Step 12 Group A — foundation verification results (read-only verification complete)

Scope: verification only. No application code, dependency, manifest, lockfile, migration or documentation change was made in Group A; no `npm ci` install was performed (existing dependencies and installed tooling were reused); no live MySQL, Supertest or browser E2E was added.

| Check | Command / evidence source | Actual result | Status |
|---|---|---|---|
| Root ESLint | `npm run lint` at root (`eslint client server`) | Exit 0, zero errors and zero warnings | PASS |
| Root Prettier | `npm run format:check` at root | "All matched files use Prettier code style!", exit 0 | PASS |
| Frontend tests | `npm test` in `client/` (`vitest run`) | 2 test files, 6 tests passed, 0 failed (34.48 s) | PASS |
| Frontend build | `npm run build` in `client/` (`react-router build`) | 108 client modules and 10 SSR modules; 8.15 kB CSS; exit 0 | PASS |
| Backend tests | `npm test` in `server/` (`node --test` over six unit files plus `tests/integration/api.test.js`) | 71 tests, 15 suites, 71 pass, 0 fail (6.29 s) | PASS |
| Dependency audits | `npm audit` at root, in `client/` and in `server/` | `found 0 vulnerabilities` in all three; exit 0 | PASS |
| Gitleaks history | `gitleaks git --redact --verbose --log-opts="--all" .` at root (v8.30.1) | 11 commits, ~643.37 KB in 472 ms, no leaks found, exit 0 | PASS |
| Gitleaks working tree | `gitleaks dir --redact --verbose .` at root | ~660.38 KB in 113 ms, no leaks found, exit 0 | PASS |
| PR #9 merge | `GET /repos/hasheel18/visco/pulls/9` (public REST API) | Merged 2026-12-18T19:34:29Z as `5a8a171`; 7 files, +137/−20 | PASS |
| PR-head CI | `GET /repos/hasheel18/visco/commits/836d8d59036e01bd23f04d51d5b3d1711b40e7b4/check-runs` | Check run "Verify" completed with `conclusion: success` (19:32:16Z–19:32:42Z) | PASS |
| `main` push CI | `GET /repos/hasheel18/visco/actions/runs?branch=main&per_page=5` | Run 50372773068, event `push`, `conclusion: success` (19:34:31Z–19:35:02Z) | PASS |
| CI step detail | `GET /repos/hasheel18/visco/actions/runs/50372773068/jobs` | Job "Verify" `conclusion: success`; all 15 steps succeeded, including three audits, lint, format check, client tests/build, server tests and Gitleaks | PASS |

Limitations and unverified areas: all CI evidence above applies to the earlier workflow revision; the Gitleaks reordering was subsequently merged through PR #10 (`f04b9f7`) and confirmed operational by the PR-head check `155744129307` and the `main` run `50475103887` (see Step 12 Group C below). Manual staged Gitleaks scanning was required until that confirmation; any change to that requirement needs an explicit developer decision. CI evidence is check-run/job metadata and step conclusions, not full runner logs; required branch-protection status checks are **not confirmed as enforced**; GitHub Dependency Review remains deferred under the approved deviation; no live MySQL migration execution, no Supertest API suite, no browser E2E or accessibility automation, no deployment or production readiness claim. The duplicate `react-router@8.5.3` copies, Windows OS signal delivery and hydration behaviour beyond jsdom remain documented risks (see [DECISIONS.md](DECISIONS.md) and [TESTING.md](TESTING.md)).

## Step 12 Group C — Milestone 01 closure documented (prepared in the working tree; integration pending review and approval)

Scope: Milestone 01 closure documented in Step 12 Group C; documentation closure prepared in the working tree; integration pending review and approval. No application code, dependency, migration, test or workflow change; no commit, PR, merge or branch operation was performed for Group C. PR #10 (`f04b9f7`) is recorded as the completion of Step 11 Group 4 (Gitleaks moved immediately after checkout), **not** as the Group C closure PR.

| Evidence | Result |
|---|---|
| `GET /repos/hasheel18/visco/pulls/10` (public REST API) | Merged 2026-12-19T10:15:07Z as `f04b9f7bbc6e5c42d1cba7e51bc34afb671c0fce`; head `071ad8082a48f007800a4e8d5076d44f24a8fc35`; 11 files, +73/−44 |
| PR-head check run | `155744129307`, job "Verify", `conclusion: success`, 10:13:24Z–10:13:40Z |
| `main` CI run | `50475103887` (run 4), head `f04b9f7`, `conclusion: success`, 10:15:10Z–10:15:40Z |
| Step detail | Job `155744641674`, `conclusion: success`; all 15 workflow steps succeeded, including step 3 "Secret scan (Gitleaks)" immediately after checkout (step 2) and before "Set up Node.js 24" (step 4) |
| Historical PR #9 evidence (preserved) | PR #9 merged as `5a8a171`; `main` run `50372773068` succeeded with all 15 steps |

Milestone 01 closure documented in Step 12 Group C; documentation closure prepared in the working tree; integration pending review and approval. Handoff: **Milestone 02 — Authentication** is the next roadmap milestone and has **not started**; its scope (secure sessions, TOTP, recovery, admin management, audit foundation) is recorded in [ROADMAP.md](ROADMAP.md) and is not implemented here.

Limitations preserved: no live MySQL migration/schema verification; no Supertest API tests; no browser E2E or accessibility testing; no deployment testing; branch-protection enforcement is not confirmed; GitHub Dependency Review remains deferred under the approved deviation; duplicate `react-router@8.5.3` copies, Windows OS signal delivery and hydration behaviour beyond jsdom remain documented risks. Manual staged Gitleaks scanning was required until the latest revision was confirmed operational by `main` run `50475103887`; any change to that requirement needs an explicit developer decision. No production readiness is claimed.

## Milestone 02 Group G4 — Authentication session foundation (implementation complete; review pending)

Scope: the approved 17-file slice on `integration/m2-1` — session policy/config, strict cookie helper, custom session middleware, parameterized `admin_sessions` repository, session service, five new `node:test` unit files, one loopback integration file, optional session-middleware injection in `createApp()`, the explicit `server/package.json` test script and four documentation updates. No new migrations, dependencies, HTTP endpoints, CSRF/origin enforcement, throttling, SMTP or UI changes; G1/G2/G3 files and existing migrations were not modified.

Implemented behaviour: password verification persists a pending `admin_sessions` row holding only the SHA-256 hash of the signed five-minute challenge with `totp_verified_at` NULL; pending rows cannot authenticate. Successful G3 challenge and TOTP verification plus an active-admin check consume the pending row and replace its hash with a fresh session hash inside `withTransaction`, setting `totp_verified_at`, `last_activity_at` and a 12-hour absolute expiry; the authenticated cookie is issued only after the database work completes. Concurrent/replayed verification yields one winner. Middleware enforces 30-minute inactivity, 12-hour absolute expiry, conditional activity touch that cannot extend absolute expiry or overwrite revocation, rotation and revocation. Cookies are HttpOnly, SameSite=Lax, host-only, session-scoped (no Max-Age/Expires when set) and Secure in production. Following review correction F-01, cookie options are derived from the validated G2 security configuration: an https `PUBLIC_ORIGIN` forces `Secure=true`, a missing validated origin fails closed and an explicit insecure override under https is rejected. Following F-05, activity updates use `GREATEST(last_activity_at, ?)` so an older overlapping timestamp cannot move activity backwards. G2 `PUBLIC_ORIGIN`/`TRUST_PROXY` are respected; only a safe five-field session DTO reaches `req.session`; no token, hash or secret reaches locals, responses or logs.

| Check | Command | Actual result |
|---|---|---|
| Syntax | `node --check` on 12 backend files (5 new sources, `app.js`, 6 new tests) | Exit 0, no output |
| Backend suite | `npm test` in `server/` | **175 tests, 175 pass, 0 fail** across 34 suites; includes 51 new G4 tests (45 unit, 6 loopback integration), covering the F-01 and F-05 regression cases |
| Lint | `npm run lint` at root | Exit 0, zero errors and zero warnings |
| Format | `npm run format:check` at root | Initially flagged 7 new files; `prettier --write` applied to those approved files; final check passed ("All matched files use Prettier code style!") |
| Whitespace | `git diff --check` | Recorded in the final handover; no whitespace error |

Limitations: no live MySQL, migration execution or production data; repository SQL is verified by injected-connection mocks and an in-memory fake repository that mirrors the conditional guards, not by a real server. `createApp()` mounts the session middleware only when injected, so existing callers and health/404 contracts are unchanged; production wiring belongs to the approved auth-endpoint slice. At G4 completion, auth endpoints, CSRF, throttling (`auth_login_attempts`), recovery, admin management and audit slices were not yet implemented; see the G5-A–G5-C section below. No staging/deployment verification and no claim of production readiness.

## Milestone 02 Groups G5-A, G5-B and G5-C — authentication completion (implementation complete; review pending)

Committed groups: G5-A (`2a61578`, 7 files: `admins` and `auth_login_attempts` repositories, `auth-throttle` service, three unit test files, additive `server/package.json` test script) with review corrections F-R1 (locked-row state preservation without UPDATE) and F-R2 (bounded duplicate-key, deadlock and `ER_LOCK_WAIT_TIMEOUT` recovery with capped backoff); G5-B (`4c5e87f`, 9 files: `auth-service`, `validators/auth`, `middleware/csrf`, `controllers/auth`, `routes/auth`, three unit test files, additive test script) with correction F-B1 (optional Origin on `GET /session`, exact Origin otherwise and on POST). Current unstaged `integration/m2-1` work: G5-C Group A (5 files: `server/src/config/auth.js`, `server.js`, `app.js`, `routes/api.js`, `.env.example`), Group B (2 files: `server/tests/integration/auth-flow.test.js`, additive test script) and Group C (8 documentation files).

Implemented behavior: `AUTH_ENABLED` defaults to `false` in development/test and is required `true` in production (fail-closed before build loading or `app.listen()`); when enabled, `loadDbConfig(env)` and `loadSecurityConfig(env)` are loaded once, all three 32-byte keys are required in every environment, and the same `security` object is shared across G4 session, G5-A throttle and G5-B CSRF/auth components. `dbPool` remains lazy with no startup ping and is closed by `server.js` shutdown; `dbConfig` and keys never reach `app.locals.config`. `createApp()` mounts trust proxy → optional G4 session → optional G5-B CSRF scoped to `/api/v1/auth` before `express.json()` → JSON parser → API/auth router → 404/static/SSR/error handling; existing callers omitting auth components are unchanged. Authentication uses Argon2id dummy verification for unknown/inactive admins, persistent 5/15/15 account/IP and TOTP throttling with snapshot-guarded resets and F-R3 post-verification checks, G4 atomic pending-to-authenticated TOTP transition, and HMAC double-submit CSRF with exact Origin (optional on GET), mandatory `Sec-Fetch-Site: same-origin`, JSON Content-Type on POST, `Cache-Control: no-store` and rotation rules.

| Check | Command | Actual result |
|---|---|---|
| Full server suite | `npm test` in `server/` | **244 tests, 244 pass, 0 fail** across 45 suites (includes 16 G5-C Group B integration tests) |
| Lint | `npm run lint` at root | Exit 0, zero errors and zero warnings |
| Format | `npm run format:check` at root | "All matched files use Prettier code style!", exit 0 |
| Syntax | `node --check` on new/modified JS | Exit 0, no output |
| Whitespace | `git diff --check` | Exit 0 (benign LF→CRLF normalization warnings on two rewritten files) |

Limitations: no live MySQL, migration execution, production data, Supertest, browser E2E or deployment validation; Group B tests inject synthetic repository state machines mirroring SQL guards and do not instrument `dbPool.getPool()`/`ping()` directly. Deferred findings: F-03 (real MySQL transaction/concurrency verification → G12), F-04 (session race/interleaving tests → G11), F-06 (challenge clock consistency → G11), F-B2 (bounded concurrent TOTP lockout race during `completeTotp`). Recovery codes, password reset, first-admin CLI, admin account management, TOTP enrollment UI, audit foundation and Helmet/CSP remain unimplemented. No production readiness is claimed.

## Milestone 02 Group G6 — Active Administrator Session Revalidation (implementation complete; review pending)

Scope: the approved 11-file slice on `integration/m2-1` — `server/src/repositories/admin-sessions.js`, `server/src/services/session-service.js`, five updated unit/integration test files and four documentation updates. No migration, dependency, endpoint, admin-management workflow or live database access; G1–G5-C source files outside the two approved source files were not modified.

Implemented behavior (closes F-02): `findActiveSessionByHash()`, `touchActivity()`, `rotate()` and `consumeChallengeAndAuthenticate()` join `admins` and require `is_active = 1 AND deactivated_at IS NULL`, preserving existing parameters and successful resolution's one `SELECT` + one conditional `UPDATE` path. When resolution or activity touch fails, `session-service.resolve()` runs a best-effort `revokeIfInactive()` helper gated by `findByTokenHash()` so arbitrary invalid tokens never issue a revocation `UPDATE`; `revokeInactiveByTokenHash()` conditionally sets `revoked_at` only for a live verified session whose administrator is inactive/deactivated, never revoking pending, expired, revoked or active-admin sessions, and swallowing cleanup errors so denial is not converted into a 500. G4 middleware clears `visco_session` and session-bound CSRF tokens become invalid (`anon` binding). Reactivation cannot resurrect a lazily revoked session; the reactivation-without-intervening-request limitation is documented with the mandatory future deactivation transaction invariant (`revokeAllForAdmin()` in the same transaction as `is_active = 0` / `deactivated_at`).

| Check | Command | Actual result |
|---|---|---|
| Focused tests | `node --test tests/unit/admin-sessions-repository.test.js tests/unit/session-service.test.js tests/integration/session.test.js tests/unit/auth-service.test.js tests/integration/auth-flow.test.js` | **69 tests, 69 pass, 0 fail** |
| Full server suite | `npm test` in `server/` | **255 tests, 255 pass, 0 fail** across 46 suites |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings |
| Syntax / Whitespace | `node --check` on modified JS; `git diff --check` | Exit 0 |

Limitations: SQL and concurrency verified by injected-connection mocks and synthetic in-memory repositories only; no live MySQL (F-03), no admin deactivation endpoint yet (deactivation simulated in synthetic fixtures), and F-04, F-06 and F-B2 remain deferred.

## Milestone 02 Group G8 — Usable Admin Bootstrap and M2 closure documentation (implementation complete)

Scope: committed as `7a06b566` within the approved 19-file implementation slice plus the seven-document M2 closure synchronization — interactive first-admin CLI, enrollment service/API, client login/enrollment/dashboard UI, protected layout, integration and frontend tests, and advisory-lock/atomic-enrollment robustness fixes (F-G8-1, F-G8-2). No new migration, dependency or G1–G7 source modification.

Implemented behavior: `npm run cli:create-first-admin` requires a TTY, hidden password + confirmation, min 15 characters, and serializes creation with `GET_LOCK('visco_first_admin', 5)` / `RELEASE_LOCK` (fail-closed timeout) plus conditional `INSERT ... WHERE NOT EXISTS` on one connection. `/api/v1/auth/enrollment/start` verifies a 5-minute single-use signed `initial_enrollment` invitation bound to the admin (email + Argon2id password), then in G1 Transaction A consumes the invitation, stores the AES-256-GCM encrypted secret, and creates the confirm challenge; `/api/v1/auth/enrollment/verify` verifies the TOTP code and in Transaction B confirms enrollment and consumes the confirm challenge. `/admin/login`, `/admin/enroll`, session-aware `AdminLayout` redirect/sign-out and authenticated `Dashboard` expose only safe session fields while preserving G5-B/C/G6 CSRF, Origin, Fetch Metadata, throttling, cookie and active-admin protections. **Owner-approved scope decision:** recovery codes/password reset, admin account management and audit foundation (`audit_logs`) are moved to later milestones; M2 retains G1–G8.

| Check | Command | Actual result |
|---|---|---|
| Server suite | `npm test` in `server/` | **261 tests, 261 pass, 0 fail** across 48 suites |
| Client suite | `npm test` in `client/` | **9 tests, 9 pass, 0 fail** across 3 files |
| Client build | `npm run build` in `client/` | Client and SSR builds succeeded |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings |
| Syntax / Whitespace | `node --check` on modified JS; `git diff --check` | Exit 0 |

Limitations and deferred findings: no live MySQL or migration execution (F-03), no Supertest/browser E2E/deployment; F-04, F-06, F-B2, F-G8-3 (enrollment endpoint throttle), F-G8-4 (stale public placeholder copy), F-G8-5 (CLI stdout invitation exposure) and the advisory-lock `RELEASE_LOCK` failure edge case remain documented; 5-minute enrollment invitation has no reissue command. No production readiness claim.

## Milestone 03 Group G1 — Category and Equipment Foundation (implementation complete; review pending)

Scope: the approved 19-file implementation group on `integration/m3-equipment-management` (14 new files: ten sources, four `node:test` files; five modified files: `server/src/app.js`, `server/src/routes/api.js`, `server/src/server.js`, `server/src/config/auth.js`, `server/package.json`), plus this separate four-document group. No new dependencies, migrations, UI, pricing rows, specifications, media, inventory, featured management, public endpoints or audit writes; no Git write operations. Following independent code review, the two approved minor fixes M1 (accept explicit `parentId: null` in `validateCategoryOrder`) and M2 (reject `null` archive bodies in `validateArchiveBody`) were applied with focused unit and HTTP regression assertions in the existing catalogue validator and integration test files.

Implemented behavior: authenticated admin endpoints under `/api/v1/admin` for category create/read/list/PATCH/order/archive and equipment create/read/list/PATCH/archive. `server/src/app.js` mounts the existing G5-B CSRF middleware on `/api/v1/admin` before `express.json()`; `server/src/routes/catalogue.js` applies `requireVerifiedAdminSession` (`401 UNAUTHORIZED` on missing/unverified session) to every route, and CSRF rotates on every application-level catalogue response. Services and repositories enforce the two-level category maximum, self-parent/descendant cycle rejection, active parent/category references, `individual|bulk` tracking and `rates|inquiry_only` pricing enums, strict input/query validation, slug normalization and uniqueness (including `ER_DUP_ENTRY` → `409 SLUG_CONFLICT` with archived slugs reserved), archive-only deletion with archived-record immutability, category archive guards for active children/equipment, and transactional display-order reordering. All SQL is parameterized with UTC timestamp bindings; DTOs expose only catalogue fields.

| Check | Command | Actual result |
|---|---|---|
| Focused tests | `node --test tests/unit/catalogue-validators.test.js tests/unit/catalogue-repositories.test.js tests/unit/catalogue-services.test.js tests/integration/catalogue-api.test.js` in `server/` (29 tests at G1 completion); `node --test tests/unit/catalogue-validators.test.js tests/integration/catalogue-api.test.js` in `server/` after M1/M2 | 29/29 pass at G1 completion; 11/11 pass after M1/M2; 0 fail |
| Full server suite | `npm test` in `server/` | **290 tests, 290 pass, 0 fail** across 54 suites |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Syntax / Whitespace | `node --check` on 18 modified/new JS files; `git diff --check` at root | Exit 0, no output |

Limitations and accepted minor findings: no live MySQL server or migration execution (F-03); repository SQL and concurrency are verified by injected-connection mocks, synthetic in-memory repositories and loopback `fetch` fixtures only. No Supertest API suite, browser E2E or deployment validation. Independent code review closed M1 and M2; accepted minor findings remain **M3** (reorder does not lock the full sibling set before validating active IDs), **M4** (no bounded `ER_LOCK_DEADLOCK` retry for competing hierarchy/archive transactions, tied to live-MySQL verification gap F-03) and **M5** (minor `toUtcString` cross-repository import, `Number()` conversion before digit-string query checks, 3- vs 6-digit ISO fractional seconds). Catalogue audit logging is deferred with the audit foundation. No production readiness claim.

## Milestone 03 Group G2-A — Equipment Pricing (implementation and documentation complete; review pending)

Scope: the approved 16-file implementation group on `integration/m3-equipment-management` (14-file core group: seven new files — `server/src/validators/equipment-pricing.js`, `server/src/repositories/equipment-pricing.js`, `server/src/services/equipment-pricing-service.js` and four `node:test` files; seven modified files — `server/package.json`, `server/src/config/catalogue.js`, `server/src/services/equipment-service.js`, `server/src/validators/catalogue.js`, `server/src/controllers/catalogue.js`, `server/src/routes/catalogue.js`, `server/src/services/catalogue-errors.js`) plus the 2-file G1 compatibility test update (`server/tests/unit/catalogue-services.test.js`, `server/tests/integration/catalogue-api.test.js`) and this four-document group. No new dependencies, migrations, schema changes, public endpoints, inventory, media, specifications, featured management, audit writes or G2-B/G2-C work; no Git write operations.

Implemented behavior: `GET /api/v1/admin/equipment/:id/pricing` and `PUT /api/v1/admin/equipment/:id/pricing` plus extended POST `/equipment` and PATCH `/equipment/:id` pricing-mode rules on the existing G1 catalogue router. `POST` with `pricingMode="rates"` requires 1–4 distinct valid rates inserted in the same transaction; `POST` with `pricingMode="inquiry_only"` rejects a supplied `rates` field. `PATCH` transitions `rates → inquiry_only` by deactivating all active rate rows atomically with other PATCH fields, rejects `inquiry_only → rates` with `409 PRICING_TRANSITION_INVALID`, and treats `rates → rates` as an idempotent no-op. `PUT` requires 1–4 valid rates, transitions `inquiry_only → rates`, updates/reactivates existing `(equipment_id, period)` rows without duplicating them, sets `active = 0` on omitted active rows (rows preserved), inserts new periods, and maps unexpected `ER_DUP_ENTRY` to `409 PRICING_CONFLICT`. Archived equipment pricing is readable via `GET` but mutations return `409 ARCHIVED_RECORD`; legacy pre-G2-A `rates` equipment with zero active rates is exposed unchanged and repaired via pricing PUT. Amounts are canonical exact decimal strings (`DECIMAL(12,2)`) through validation, SQL bindings and the `PricingDTO` allow-list, with no floating-point conversion. Pricing writes use the G1 `withTransaction` helper on one connection, locking the equipment row first and pricing rows second in deterministic ascending ID order, with full rollback on failure. Production composition always constructs and injects the real `createEquipmentPricingRepository` and fails fast on missing dependencies; no no-op fallback exists.

| Check | Command / context | Actual result |
|---|---|---|
| Focused G2-A tests | `node --test tests/unit/equipment-pricing-validators.test.js tests/unit/equipment-pricing-repositories.test.js tests/unit/equipment-pricing-services.test.js tests/integration/equipment-pricing-api.test.js` in `server/` | **17 tests, 17 pass, 0 fail** across 4 files |
| Full server suite | `npm test` in `server/` (four G2-A files added to the explicit test script) | **307 tests, 307 pass, 0 fail** across 58 suites (includes all G1 regression tests) |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Syntax / Dependency audit | `node --check` on 15 changed/new JS files; `npm audit --omit=dev` in `server/` | Exit 0; `found 0 vulnerabilities` for production dependencies |
| Whitespace | `git diff --check` at root | Exit 0 (benign LF→CRLF normalization warnings only) |

Limitations and minor findings: no live MySQL server, migration execution or real transaction/concurrency verification (F-03); repository SQL and concurrency are verified by injected-connection mocks, synthetic in-memory repositories and loopback `fetch` fixtures only. No bounded `ER_LOCK_DEADLOCK` / `ER_LOCK_WAIT_TIMEOUT` retry (G1 finding M4), no audit logging (deferred with the audit foundation), no Supertest suite, browser E2E or deployment validation, and no merge into `main`. Minor findings **M-G2A-1** (circular ESM validator import between `validators/catalogue.js` and `validators/equipment-pricing.js`, safe under ESM function declarations and covered by all tests) and **M-G2A-2** (`equipmentService.create()` maps any `ER_DUP_ENTRY` to `SLUG_CONFLICT`, including a hypothetical pricing insert duplicate that cannot occur under the new equipment row lock in normal operation). No production readiness claim.

## Milestone 03 Group G2-B — Category Specification Templates (implementation and documentation complete; review pending)

Scope: the approved 17-file implementation group on `integration/m3-equipment-management` (7 new files: `server/src/validators/specification-templates.js`, `server/src/repositories/specification-templates.js`, `server/src/services/specification-template-service.js` and four `node:test` files; 10 modified files: `server/package.json`, `server/src/config/catalogue.js`, `server/src/repositories/categories.js`, `server/src/services/category-service.js`, `server/src/controllers/catalogue.js`, `server/src/routes/catalogue.js`, `server/src/services/catalogue-errors.js`, `server/src/validators/catalogue.js`, `server/tests/unit/catalogue-services.test.js`, `server/tests/integration/catalogue-api.test.js`), plus this four-document group. No new dependencies, database migration or schema changes, public endpoints, equipment specification value writes, inventory, media, featured management, audit writes or G2-C work; no Git write operations.

Implemented behavior: six authenticated admin endpoints under `/api/v1/admin` for category-local specification templates — list by category, get by ID, create, PATCH, full-set reorder and DELETE. Templates are strictly category-local (no parent inheritance) with `text|number|boolean|date` value types and optional units for all types; names are trimmed to 1–150 characters with control characters rejected, units are nullable/trimmed/≤50 characters with control characters rejected, `required` is a strict boolean, `displayOrder` is an integer `0..4294967295`, unknown keys and `null` bodies are rejected, and PATCH requires at least one field. New templates append after the current maximum `display_order` unless an explicit order is supplied; full-set reorder requires the exact distinct set of category template IDs and assigns zero-based positions. Duplicate category-local names (including `ER_DUP_ENTRY`) return `409 TEMPLATE_NAME_CONFLICT`; changing `valueType` while linked specifications exist returns `409 TEMPLATE_HAS_VALUES`; optional-to-required promotion is permitted without checking or backfilling existing equipment (required-field enforcement belongs to G2-C writes). Archived categories allow template reads but reject mutations with `409 CATEGORY_ARCHIVED`; category archival is blocked with `409 CATEGORY_HAS_TEMPLATES` while any templates remain. Template deletion runs inside `withTransaction` after explicitly detaching all linked `equipment_specifications`: copy `name`/`unit` into `custom_name`/`custom_unit`, set `template_id = NULL`, and preserve `value_type`, typed values and `display_order`, then delete the template and return `{"detached":number,"template":TemplateDTO}` (pre-deletion snapshot); the schema's `ON DELETE SET NULL` is never relied upon for label preservation. All mutations use one connection with deterministic lock order (category row → template rows ascending ID → linked equipment specification rows ascending ID), with full rollback on any failure. Production composition always constructs and injects the real `createSpecificationTemplatesRepository` and fails fast on missing dependencies; no no-op fallback exists.

| Check | Command / context | Actual result |
|---|---|---|
| Focused G2-B tests | `node --test tests/unit/specification-templates-validators.test.js tests/unit/specification-templates-repository.test.js tests/unit/specification-templates-service.test.js tests/integration/specification-templates-api.test.js` in `server/` | **21 tests, 21 pass, 0 fail** across 4 files |
| Full server suite | `npm test` in `server/` (four G2-B files added to the explicit test script) | **328 tests, 328 pass, 0 fail** across 62 suites (includes all G1 and G2-A regression tests) |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Syntax | `node --check` on 16 changed/new JS files | Exit 0 |
| Whitespace | `git diff --check` at root | Exit 0 (benign LF→CRLF normalization warnings only) |

Limitations and minor findings: no database migration was needed; no live MySQL server, migration execution or real transaction/concurrency verification (F-03); repository SQL and concurrency are verified by injected-connection mocks, synthetic in-memory repositories and loopback `fetch` fixtures only. No bounded `ER_LOCK_DEADLOCK` / `ER_LOCK_WAIT_TIMEOUT` retry (G1 finding M4), no audit logging (deferred with the audit foundation), no Supertest suite, browser E2E or deployment validation, and no merge into `main`. Minor findings **M-G2B-1** (validator ESM circular import chain, same class as M-G2A-1, safe under ESM function declarations and covered by all tests) and **M-G2B-2** (unlocked `findById` to resolve `category_id` before locking in PATCH/DELETE; template category ownership is immutable in the current API). A pre-existing flaky assertion in unrelated `tests/unit/auth-service.test.js` (base64url token starting with `_` against `/^visco_session=[A-Za-z0-9]/`) was observed once and passed on reruns; left untouched outside scope. Milestone 03 is **not** complete: G2-C (equipment specification values and required-template enforcement), media, featured management and later slices remain. No production readiness claim.

## Milestone 03 Group G2-C — Equipment Specifications (implementation and documentation complete; review pending)

Scope: the approved 18-file implementation group on `integration/m3-equipment-management` based on `760a8fd` (7 new files: three sources — `server/src/validators/equipment-specifications.js`, `server/src/repositories/equipment-specifications.js`, `server/src/services/equipment-specifications-service.js` — and four `node:test` files — `server/tests/unit/equipment-specifications-validators.test.js`, `server/tests/unit/equipment-specifications-repository.test.js`, `server/tests/unit/equipment-specifications-service.test.js`, `server/tests/integration/equipment-specifications-api.test.js`; 11 modified files: `server/package.json`, `server/src/config/catalogue.js`, `server/src/controllers/catalogue.js`, `server/src/routes/catalogue.js`, `server/src/services/catalogue-errors.js`, `server/src/services/equipment-service.js`, `server/tests/integration/catalogue-api.test.js`, `server/tests/integration/equipment-pricing-api.test.js`, `server/tests/integration/specification-templates-api.test.js`, `server/tests/unit/catalogue-services.test.js`, `server/tests/unit/equipment-pricing-services.test.js`), plus this separate four-document update. No new dependencies, migrations or schema changes, public endpoints, UI, media, inventory, featured management, audit writes or later-slice work; no Git write operations.

Implemented behavior: `GET /api/v1/admin/equipment/:id/specifications` and `PUT /api/v1/admin/equipment/:id/specifications` on the existing catalogue router. PUT is a declarative full-set replacement with three disjoint strict entry kinds — template-backed `{"templateId","value"}`, custom `{"name","valueType","unit"?,"value"}` and explicit detachment `{"specificationId","detach": true}` — and rejects unknown keys, mixed fields, `null` bodies, duplicate template IDs, duplicate detachment IDs and case-insensitively duplicate submitted custom names. Template-backed entries must reference an active template of the equipment's own category (`409 SPECIFICATION_TEMPLATE_INVALID`); required category templates must be submitted on PUT (`409 REQUIRED_SPECIFICATION_MISSING`), while legacy GET remains readable without enforcing required templates. Omitted existing rows are physically deleted; explicit detachment requires an existing template-backed row of the same equipment (`409 SPECIFICATION_DETACH_INVALID`), copies the template's `name`/`unit` into `custom_name`/`custom_unit`, sets `template_id = NULL`, and preserves row `id`, `value_type`, typed value, `display_order` and `created_at`; a template cannot be both submitted and detached (`409 SPECIFICATION_CONFLICT`). Supported value types are trimmed `text` (1–1000 characters), exact decimal strings for `DECIMAL(20,6)` canonicalized to six fractional digits by string operations only (no floating-point conversion), strict JSON `boolean` and calendar-valid `YYYY-MM-DD` `date` strings (years `1000..9999`); template-backed values are validated against the template's declared `value_type`. Resulting custom names must be unique per equipment case-insensitively (`409 SPECIFICATION_NAME_CONFLICT`) and must not collide with active category template names (`409 SPECIFICATION_TEMPLATE_NAME_CONFLICT`), with unexpected `ER_DUP_ENTRY` mapped to `409 SPECIFICATION_CONFLICT`. Template-backed rows take their template's `display_order`, detached rows retain their `display_order`, and custom rows are assigned consecutive positions after the maximum of those orders in submission order (`409 ORDER_CONFLICT` on exhaustion); GET and PUT return deterministic template-first ordering. `PATCH /equipment/:id` rejects a `categoryId` change with `409 CATEGORY_CHANGE_WITH_SPECIFICATIONS` while any specification rows exist. Archived equipment and archived categories allow GET but reject PUT (`409 ARCHIVED_RECORD` / `409 CATEGORY_ARCHIVED`). All PUT work uses one `withTransaction` connection with deterministic lock order (equipment row → category row → category template rows ascending ID → existing specification rows ascending ID), validates all entries before destructive writes, and rolls back completely on any failure; GET uses direct parameterized reads. Controllers map rows through a frozen 10-field `SpecificationDTO` allow-list; production composition always constructs and injects the real `createEquipmentSpecificationsRepository`, failing fast on missing dependencies with no no-op fallback.

| Check | Command / context | Actual result |
|---|---|---|
| Focused G2-C tests | `node --test tests/unit/equipment-specifications-validators.test.js tests/unit/equipment-specifications-repository.test.js tests/unit/equipment-specifications-service.test.js tests/integration/equipment-specifications-api.test.js` in `server/` | **26 tests, 26 pass, 0 fail** across 4 files; plus 1 new G2-C category-change guard assertion in `tests/unit/catalogue-services.test.js` |
| Full server suite | `npm test` in `server/` (four G2-C files added to the explicit test script) | **355 tests, 355 pass, 0 fail** across 66 suites (includes all G1, G2-A and G2-B regression tests) |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Syntax | `node --check` on 17 new/modified backend JS files | Exit 0, no output |
| Whitespace | `git diff --check` at root | Exit 0 (benign LF→CRLF normalization warnings only) |
| Documentation consistency | Review of the four updated documents against the G2-C implementation | Contracts, error codes, DTO fields, lock order, protections and limitations match the source |

Limitations and accepted minor findings: no live MySQL server, migration execution or real transaction/concurrency verification (F-03); repository SQL and concurrency are verified by injected-connection mocks, synthetic in-memory repositories and loopback `fetch` fixtures only. No bounded `ER_LOCK_DEADLOCK` / `ER_LOCK_WAIT_TIMEOUT` retry (G1 finding M4); GET may temporarily return a missing template name during concurrent template changes; renaming a custom specification may create a new row identity; JavaScript lowercasing and MySQL `utf8mb4_0900_ai_ci` accent-insensitive collation can differ in case-folding/accent behavior. Specification audit logging remains deferred with the audit foundation (`audit_logs`); no browser E2E, Supertest suite or deployment validation, and no merge into `main`. One unrelated intermittent CSRF test failure was observed under parallel full-suite execution; the isolated test passed and the recorded full-suite run passed 355/355. These are accepted limitations, not newly discovered blockers. Milestone 03 is **not** complete: media, featured management and later slices remain. No production readiness claim.

## Milestone 03 Group G2-D — Equipment Media & Featured Management (implementation and documentation complete; review pending)

Scope: the approved 19-file implementation group on `integration/m3-equipment-management` at `fc3ea9d` (5 new sources: `server/src/config/media.js`, `server/src/integrations/cloudinary-media.js`, `server/src/validators/equipment-media.js`, `server/src/repositories/equipment-images.js`, `server/src/services/equipment-media-service.js`; 5 new `node:test` files: `server/tests/unit/equipment-media-validators.test.js`, `server/tests/unit/equipment-media-repository.test.js`, `server/tests/unit/equipment-media-service.test.js`, `server/tests/unit/cloudinary-media.test.js`, `server/tests/integration/equipment-media-api.test.js`; 9 modified files: `server/package.json`, `server/.env.example`, `server/src/app.js`, `server/src/config/catalogue.js`, `server/src/controllers/catalogue.js`, `server/src/repositories/equipment.js`, `server/src/routes/catalogue.js`, `server/src/services/catalogue-errors.js`, `server/src/services/equipment-service.js`), plus this separate four-document update. No new dependencies, migrations or schema changes, public endpoints, admin UI, audit writes or later-slice work; no Git write operations.

Implemented behavior: six authenticated admin endpoints under `/api/v1/admin` — `GET`/`POST /equipment/:id/images`, `PUT /equipment/:id/images/order`, `DELETE /equipment/:id/images/:imageId`, `GET /equipment/featured` and `PUT /equipment/featured/order`. Uploads are strict JSON Base64 (`{"fileName","contentType","dataBase64"}`) with canonical Base64 round-trip validation, JPEG/PNG/WebP magic-byte checks, 10 MB decoded maximum and 10 images per equipment (`409 IMAGE_LIMIT_EXCEEDED`), using a path-scoped `MEDIA_UPLOAD_BODY_LIMIT` (default `14mb`) before the global `/api` JSON limit. Cloudinary integration uses zero-dependency SHA-1-signed REST `upload`/`destroy` with `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, optional `CLOUDINARY_UPLOAD_FOLDER`, host/HTTPS URL validation, a 15-second timeout and static `502 MEDIA_PROVIDER_ERROR` errors; credentials stay isolated from `app.locals.config`, fail closed in development/test and are required in production. Missing or archived equipment is rejected before provider contact; provider upload runs first and any transaction failure rolls back and triggers best-effort compensating `destroy()`. `DELETE` removes the database row first and then best-effort destroys the provider asset. Primary image is the lowest `display_order`, then lowest `id`; uploads append after the maximum order and `PUT /images/order` assigns `0..n-1`; featured ordering is full-set over active equipment (`0..n-1`, others `NULL`), and archiving clears `featured_order` in the same transaction while leaving image `GET` reads available and blocking image mutations (`409 ARCHIVED_RECORD`). All PUT/DELETE work uses one `withTransaction` connection with deterministic lock order and full rollback; controllers expose only the frozen 7-field `EquipmentImageDTO` (never `provider_public_id` or secrets). All G1/G5-B authentication, authorization, CSRF, Origin, Fetch Metadata, `no-store`, CSRF rotation and safe error handling protections are inherited unchanged; production composition always constructs the real image repository and Cloudinary provider with no no-op fallback.

| Check | Command / context | Actual result |
|---|---|---|
| Focused G2-D tests | `node --test` on the five new G2-D unit/integration test files in `server/` | **20 tests, 20 pass, 0 fail** across 5 suites |
| Full server suite | `npm test` in `server/` (five G2-D files added to the explicit test script) | **375 tests, 375 pass, 0 fail** across 71 suites (includes all G1, G2-A, G2-B and G2-C regression tests) |
| Client suite | `npm test` in `client/` | **9 tests, 9 pass, 0 fail** across 3 files |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Syntax | `node --check` on 17 changed/new backend JS files | Exit 0, no output |
| Whitespace | `git diff --check` at root | Exit 0 (benign LF→CRLF normalization warnings only) |
| Loopback HTTP verification | `tests/integration/equipment-media-api.test.js` with the real Express/auth/CSRF stack and synthetic repositories/provider | Complete upload→GET→reorder→primary→delete lifecycle, validation/`502`/compensating cleanup, featured ordering and archive clearing, plus G1/G2-A/G2-C regressions passed |
| Documentation consistency | Review of the four updated documents against the G2-D implementation | Contracts, DTO fields, error codes, lock order, security controls and limitations match the source |

Limitations and accepted findings: no live MySQL server, migration execution or real transaction/concurrency verification (F-03); repository SQL and provider signing are verified by injected-connection mocks, synthetic in-memory repositories, stubbed `fetch` and loopback `fetch` fixtures only. No live Cloudinary API verification, no bounded `ER_LOCK_DEADLOCK` / `ER_LOCK_WAIT_TIMEOUT` retry (G1 finding M4), no audit logging (deferred with the audit foundation `audit_logs`), no admin media/featured UI, no browser E2E, Supertest suite or deployment validation, and no merge into `main`. **Metadata removal is outstanding:** no Cloudinary transformation or image re-encoding library has been configured or verified, so no metadata stripping is implemented or claimed, and the `docs/SECURITY.md` requirement remains open for a verified solution before production release. Best-effort provider `destroy()` after a committed image delete can leave a remote orphaned asset if the provider is unavailable. One pre-existing intermittent assertion in unrelated `tests/integration/auth-flow.test.js` (base64url `visco_session` token starting with `-` against `/^visco_session=[A-Za-z0-9]/`) failed once during the first full-suite run; the isolated file passed 17/17 and the final full-suite run passed 375/375, with that test left untouched outside scope. Milestone 03 is **not** complete and **not** production-ready: at G2-D completion, public catalogue reads, admin catalogue UI (partly delivered in M3-UI-1 below), verified metadata removal and later slices remained.

## Milestone 03 UI Group M3-UI-1 — Category, Equipment and Pricing Admin Screens (implementation and documentation complete; review pending)

Scope: the approved 16-file implementation group on `integration/m3-equipment-management` at `f855f29` (7 new sources/components: `client/app/lib/catalogue-client.js`, `client/app/lib/catalogue-helpers.js`, `client/app/components/admin/feedback.jsx`, `client/app/components/admin/rates-editor.jsx`, `client/app/routes/admin/categories.jsx`, `client/app/routes/admin/equipment.jsx`, `client/app/routes/admin/equipment-pricing.jsx`; 4 modified files: `client/app/routes.js`, `client/app/layouts/admin.jsx`, `client/app/routes/admin/dashboard.jsx`, `client/tests/routes/admin-dashboard.test.jsx`; 5 new test files: `client/tests/lib/catalogue-client.test.js`, `client/tests/components/rates-editor.test.jsx`, `client/tests/routes/admin-categories.test.jsx`, `client/tests/routes/admin-equipment.test.jsx`, `client/tests/routes/admin-equipment-pricing.test.jsx`), plus this four-document update. JavaScript only; no new dependency, migration, backend change, public endpoint, specification/media/featured screen or Git write operation.

Implemented behavior: authenticated React admin screens at `/admin/categories` (hierarchical list, archived toggle, create/edit, per-level move up/down via `PUT /categories/order`, archive with server guard errors), `/admin/equipment` (search/category/archived filters, pagination, create with rates when `pricingMode="rates"`, edit sending only changed fields, archive, Pricing link) and `/admin/equipment/:id/pricing` (mode/currency display, stored active/inactive rates, exact decimal rate editor via `PUT /pricing`, read-only for archived equipment). `client/app/lib/catalogue-client.js` provides shared same-origin `/api/v1/admin` calls with `credentials: "same-origin"`, JSON `Content-Type` on writes and `X-CSRF-Token` read from the current non-HttpOnly `visco_csrf` cookie on each request so rotated tokens remain valid without bypassing HMAC CSRF, exact `Origin` or `Sec-Fetch-Site: same-origin` checks. `client/app/lib/catalogue-helpers.js` and `RatesEditor` mirror server name/slug bounds and exact positive decimal rate validation (≤2 fractional digits, 1–4 distinct periods); all screens have loading, validation, busy, success and error states. Admin navigation and dashboard copy were updated to link to the new catalogue screens. API contracts and all server security controls remain unchanged.

| Check | Command / context | Actual result |
|---|---|---|
| Client suite | `npm test` in `client/` | **22 tests, 22 pass, 0 fail** across 8 files (up from 9/9) |
| Full server suite | `npm test` in `server/` | **375 tests, 375 pass, 0 fail** across 71 suites |
| Lint / Format | `npm run lint` and `npm run format:check` at root | Exit 0, zero errors/warnings; "All matched files use Prettier code style!" |
| Client build | `npm run build` in `client/` | Client (123 modules) and SSR (20 modules) builds succeeded |
| Syntax | `node --check` on 4 new/modified backend-free `.js` files | Exit 0; JSX parsed by ESLint, Vitest and Vite build |
| Whitespace | `git diff --check` at root | Exit 0 |
| Loopback HTTP workflow | Shared `catalogue-client.js` against real Express + auth/CSRF + catalogue stack with synthetic repositories and live cookie-jar rotation | **PASS** (`LOOPBACK_WORKFLOW_OK`): login/TOTP → create/reorder/patch categories → create `rates` equipment → GET/PUT exact decimal pricing → create/search/patch/archive equipment → `409 CATEGORY_IN_USE`, `409 ARCHIVED_RECORD` |
| Documentation consistency | Review of the four updated documents against the M3-UI-1 implementation | Routes, API client/CSRF handling, validation, test counts and limitations match the source |

Limitations: **no live MySQL verification (F-03), no browser E2E, no staging or deployment validation**; the loopback HTTP workflow used synthetic in-memory repositories and a browser-like cookie/`fetch` shim rather than a real browser or database. Category ordering uses per-level Move up/down controls (no drag-and-drop). Specification-template, equipment-specification, media and featured admin screens remain for M3-UI-2; public catalogue reads remain deferred. Existing accepted limitations (no bounded deadlock retry G1 M4, deferred audit logging, outstanding image metadata removal, remote media orphan risk) remain unchanged. Two transient pre-existing flaky assertions in unrelated server auth/CSRF tests were observed under repeated parallel full-suite runs; isolated files passed and the final full suite passed 375/375, with those tests left untouched outside scope. Milestone 03 is **not** complete and **not** production-ready.

## Technical debt log

Format: ID / priority / impact / proposed resolution / status. No entries recorded yet. Record debt here as it is identified and fix it in small slices; see [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md#13-dependencies-and-technical-debt).

## Current task and next step

Current task on `integration/m3-equipment-management`: Milestone 03 M3-UI-1 category, equipment and pricing admin UI implementation and its four-document update are complete and locally validated (22/22 client tests, 375/375 server tests, lint/format/build/syntax/diff-check clean, loopback HTTP workflow passed), pending developer self-review and explicit approval before any Git operation. G1, G2-A, G2-B and G2-D documentation remain preserved; Milestone 03 is not yet complete (specification/media/featured admin screens for M3-UI-2, public reads, verified metadata removal and later slices remain) and is not production-ready. No M3-UI-1 commit, PR or merge to `main` has been made.

Historical status — Milestone 02 closure documentation synchronization on `integration/m2-1` after committed G1–G8 work. G1–G5-C (`81e2ca7`), G6 (`fc81a81`) and G8 (`7a06b566`, 261/261 server tests, 9/9 client tests, clean lint and format check) are committed; the owner has moved recovery/password reset, admin account management and audit foundation out of M2 to later milestones. No PR or merge to `main` has been created for M2 closure. PR #9 (`5a8a171`) merged the CI workflow and PR #10 (`f04b9f7`) completed Step 11 Group 4 by moving Gitleaks immediately after checkout; PR #10 is not the Group C closure PR. Required branch-protection status checks are not confirmed as enforced. Step 11 Groups 1–4 are complete; Step 12 Group A verification passed; Milestone 01 closure documented in Step 12 Group C. No deployment has been performed. Human review during solo development means developer self-review and explicit approval, not independent peer review; AI-generated reviews are advisory.

Next step for Milestone 03 M3-UI-1: await developer self-review and explicit approval of the M3-UI-1 implementation and this four-document update before any Git operation; remaining M3/later work includes M3-UI-2 (specification-template, equipment-specification, media and featured admin screens), public catalogue and details SSR reads, a verified metadata-removal solution before production release, live MySQL/Cloudinary/browser E2E verification, and the deferred audit foundation. Milestone 03 remains open and is not production-ready, and the accepted limitations above remain in force.

Historical Milestone 02 next step (preserved): await developer self-review and explicit approval of the committed G1–G8 authentication work and this closure documentation, then decide on an integration-branch PR from `integration/m2-1` to `main`; later milestones will cover the owner-deferred recovery codes/password reset, admin account management (including the atomic deactivation transaction invariant) and audit foundation. Remaining validations: no live MySQL integration or migration execution; no Supertest API tests; no browser E2E or accessibility testing; no deployment testing; provider privacy and long-term free availability; individual branch-protection restrictions have not been independently enforcement-tested; required branch-protection status checks are not confirmed as enforced; manual staged Gitleaks scanning was required until the latest revision was confirmed operational by `main` run `50475103887` and any change to that requirement needs an explicit developer decision; GitHub Dependency Review is deferred by approval (documented deviation); CodeQL and Dependabot version updates remain deferred; OS signal delivery for graceful shutdown on Windows; hosting, same-origin deployment topology and production readiness; recovery/admin management and audit design; full hydration/SSR behaviour beyond the jsdom unit tests. The two identical React Router copies are documented and smoke-tested but remain an integration risk. No further Git operation or PR change without approval.

## Session handover template

- Date / milestone / task:
- Approved scope:
- Files changed:
- Commands and actual results:
- Decisions / risks / blockers:
- Pending work:
- Next task:
- Commit status:
