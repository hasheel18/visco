# Testing strategy
Comprehensive hybrid testing: Vitest unit tests, React Testing Library components, Supertest API integration with isolated MySQL, Playwright critical E2E (Chromium, Firefox, WebKit), manual browser/device tests, authorized OWASP ZAP, Lighthouse, axe-core, business acceptance and recovery tests. GitHub Actions runs the CI checks described in the CI workflow; required branch-protection status checks are not confirmed as enforced.

Critical scenarios: invalid password/OTP denied; recovery codes single-use; unauthenticated finance access denied; last admin protected; negative/concurrent stock updates rejected; maintenance stock unavailable; inactive rates hidden; exact cashbook calculations; no duplicate maintenance expenses; private receipt access denied; audit immutable via UI/API; successful backup restore; correct WhatsApp prefill.

Targets: all critical workflows pass; at least 80% critical business logic coverage; zero known unresolved critical vulnerabilities; Lighthouse performance 90+, SEO/accessibility 95+; LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (field targets at 75th percentile when data exists); WCAG 2.2 AA. Scores do not prove compliance. Use synthetic data and separate environments. Record commands, results, failures and manual evidence.

## Step 08 foundation verification (completed; not an automated test suite)

At Step 08, automated testing infrastructure (Vitest, React Testing Library, Supertest, Playwright), ESLint/Prettier and CI/CD were **deferred to Step 11**. Step 11 Groups 1–4 subsequently adopted backend unit tests, Vitest/React Testing Library, ESLint/Prettier and CI; Supertest and Playwright are not implemented. At Step 08 no automated test suite existed; the results below are tool-observed command outputs or developer-confirmed manual checks, recorded with their source. The Step 10 `node:test` suite described later is separate and does not replace the framework-based suite.

| Check | Source | Actual result |
|---|---|---|
| `npm ls --depth=0` / `npm ls --all` | Tool-observed | Exactly 10 approved direct dependencies at pinned versions; 57 unmet **optional** peers/platform entries only; 0 non-optional problems |
| `npm audit` | Tool-observed | `found 0 vulnerabilities` in working tree and isolated copy; no fixes applied |
| `npm ci` in isolated copy | Tool-observed | `added 173 packages, audited 180 packages`; 0 vulnerabilities; lockfile reproduced |
| `npm run build` | Tool-observed | Client (108 modules) and SSR (10 modules) builds succeeded; `build/client/assets/` and `build/server/index.js` generated |
| CSS source-detection discrepancy | Tool-observed | Automatic detection scanned `node_modules/tailwindcss/dist/lib.*` in the isolated copy (47.59 kB / 537 selectors); explicit `source(none)` + `@source "../"` restored 8,154 bytes / 37 selectors / identical SHA-256. Only the CSS artifact was compared — not all build artifacts. |
| Public SSR, admin client rendering, hydration, direct refresh, client-side navigation and smoke tests | Developer-confirmed manual checks | Successful; not independently re-executed |
| `/favicon.ico` 404 | Developer-observed and corrected | Resolved by declaring `/favicon.svg` in the root document; no ICO tool or dependency introduced; a direct manual `/favicon.ico` request still has no matching asset |

## Step 09 Express foundation verification (completed; direct smoke checks, not an automated suite)

No test framework was introduced; the temporary scripts used below were deleted after execution.

| Check | Command / context | Actual result |
|---|---|---|
| Backend syntax | `node --check` on `app.js`, `server.js`, `config/index.js`, `controllers/health.js`, `routes/api.js`, `middleware/errors.js` | Exit 0 |
| Dependency review | `npm ls --depth=0`; `npm ls react-router express @react-router/express --all`; `npm audit --omit=dev` in `server/` | Direct deps `express@5.3.0` and `@react-router/express@8.5.3`; peer-resolved `react-router@8.5.3` deduped; `found 0 vulnerabilities` |
| Dependency resolution | `import.meta.resolve("react-router")` from `server/` and `client/` | Two physical copies, both version 8.5.3: `server/node_modules/react-router/dist/production/index.js` and `client/node_modules/react-router/dist/production/index.js` |
| Development servers | `npm run dev` in `server/` and `npm run dev` in `client/` | Express listened on `127.0.0.1:3001`; Vite on `127.0.0.1:5173`; `/api` proxy behavior was verified by the HTTP fetch checks below, not from Vite console output |
| Development API | Temporary fetch script against ports 3001 and 5173 | `/api/health` returned 200 with the expected JSON through both direct and proxied routes; `X-Powered-By` absent; `/api/does-not-exist` returned JSON 404 in both; malformed JSON `POST` returned JSON 400 `INVALID_JSON`; Express root returned JSON 404 |
| Development frontend | Same temporary fetch script | `/` returned 200 HTML containing `PUBLIC_SERVER_VERIFICATION_DATA` and the expected title; `/admin` returned 200 HTML with `noindex, nofollow`, `ADMIN_FALLBACK_VERIFICATION`, the development warning and no client-loader marker in the SSR shell |
| Graceful shutdown | Temporary script importing `startServer` and calling `shutdown("test")` | Health check 200; logs showed `test received; shutting down.` and `shutdown complete.`; `server.listening` was `false` afterward |
| Client build | `npm run build` in `client/` | Client 108 modules and SSR 10 modules built successfully; `build/client/assets/` and `build/server/index.js` regenerated |
| Production startup | `$env:NODE_ENV='production'; $env:PORT='3020'; node server/src/server.js` from repository root | Logged `production listening on http://127.0.0.1:3020`; absolute build paths worked without `client/` as cwd |
| Production API | Temporary fetch script against port 3020 | `/api/health` 200 with `environment: "production"`; `X-Powered-By` absent; unknown API route JSON 404; malformed JSON 400 `INVALID_JSON` |
| Production SSR | Same temporary fetch script | `/` 200 HTML with SSR marker/title and `/assets/...` references; `/admin` 200 HTML with `noindex, nofollow`, fallback marker, client-loader asset and warning; unknown non-API path returned React Router HTML 404 |
| Production assets | Same temporary fetch script and a direct CSS fetch | `/favicon.svg` 200 `image/svg+xml`; four referenced JS assets 200 with `public, max-age=31536000, immutable`; `root-4oJwyPv5.css` 200 `text/css; charset=utf-8` |

A Windows `process.kill(pid, "SIGINT")` attempt terminated the process before the signal handler could log, so graceful shutdown was verified by invoking the same `shutdown()` function directly rather than by OS signal delivery. React Router logged its own 404 stack in the server console for an unknown non-API path; the HTTP response was a safe HTML 404 with no stack trace. Browser hydration, navigation and console cleanliness were subsequently checked independently in Groups C and D (below). No deployment readiness, hosting topology or production data check is claimed.

## Step 09 Groups C and D integration verification (completed; read-only testing, not an automated suite)

Development and production integration tests were executed with the documented commands; no source files or dependencies were changed and no test framework was added. Browser checks used headless Chrome through its DevTools protocol.

| Check | Context | Actual result |
|---|---|---|
| Group C development | `npm run dev` in `server/` and `npm run dev` in `client/` | Express on `127.0.0.1:3001`; Vite on `127.0.0.1:5173`; direct and proxied `/api/health` 200; direct and proxied unknown API route JSON 404 |
| Group C public and admin | HTTP plus headless Chrome | `/` 200 with SSR marker and title; `/admin` 200 with `noindex, nofollow` and fallback marker; the client loader replaced the fallback with `ADMIN_CLIENT_VERIFICATION_READY` on direct load; home/admin client-side navigation worked; 0 browser console errors |
| Group D build and startup | `npm run build` in `client/`; `$env:NODE_ENV = "production"; $env:PORT = "3020"; node server/src/server.js` from repository root | Client 108 modules and SSR 10 modules built; Express logged production listening on `127.0.0.1:3020`; absolute build paths resolved from the repository root |
| Group D API | Fetch against port 3020 | `/api/health` 200 with `environment: "production"`; unknown API route JSON 404 for GET and POST; malformed JSON 400 `INVALID_JSON`; oversized JSON 413 `PAYLOAD_TOO_LARGE`; `X-Powered-By` absent |
| Group D public and admin | HTTP plus headless Chrome | `/` 200 with SSR title and marker; `/admin` 200 with `noindex, nofollow`, fallback marker and client-loader asset; hydration and direct load produced `ADMIN_CLIENT_VERIFICATION_READY`; home/admin navigation worked |
| Group D assets | Fetched all HTML-referenced assets and the favicon | Six JS and one CSS asset returned 200 with `public, max-age=31536000, immutable`; `/favicon.svg` 200 `image/svg+xml` |
| Group D error safety | Scanned response bodies | API error responses and the unknown non-API HTML 404 contained no stack traces, filesystem paths or secrets; the HTML 404 includes React Router's serialized route-not-found message for hydration only |

Accepted observation: React Router logs its own `Error: No route matches URL ...` with stack frames and absolute `C:\...\server\node_modules\...` paths to the **production server console** for unknown non-API paths. The HTTP response remains a safe HTML 404 with no stack trace, filesystem path or secret. This framework console logging is accepted and is not a blocker; suppressing it would require a source change outside the approved scope. On that deliberate bad URL the browser logs the expected 404 resource error and React Router's error object; clean `/` and `/admin` loads produced no browser console errors.

These foundation checks do **not** establish comprehensive accessibility compliance, complete security verification or production readiness. They do not replace the critical-scenario catalogue above, which remains to be automated in Step 11. Keep development servers bound to localhost (dev via `--host 127.0.0.1`; preview via shell `HOST=127.0.0.1`) and do not expose the unauthenticated admin placeholder publicly.

## Step 10 database foundation verification (completed; mocked/static verification, not a MySQL integration suite)

The suite uses Node's built-in `node:test` and `node:assert` — no test framework or new dependency. All cases inject mocks; **no database was contacted**. Results recorded from the command run:

| Check | Command / context | Actual result |
|---|---|---|
| Unit suite | `node --test tests/unit/db-config.test.js tests/unit/db-pool.test.js tests/unit/migrations.test.js` from `server/` | 47 tests, 47 pass, 0 fail (10 config, 10 pool, 27 migration) |
| Syntax | `node --check` on backend sources and the three test files | Exit 0 |
| Dependency tree | `npm ls --depth=0`; `npm ls mysql2 --all` | `express@5.3.0`, `@react-router/express@8.5.3`, `mysql2@3.26.6`; transitive peer `@types/node@26.6.12` only |
| Dependency audit | `npm audit --omit=dev`; `npm audit` | Both reported `found 0 vulnerabilities` |
| Static SQL validation | Temporary script using the runner's own `splitStatements`, `extractCreatedTables` and `loadMigrations` helpers | 24 tables, 24 DDL statements, 23 foreign keys, all approved deletion policies and constraints verified; script deleted after use |
| Health preservation | Loopback `startServer()` + `fetch /api/health` + `shutdown()` | 200 liveness JSON unchanged; pool close is a no-op when uninitialized; `server.listening === false` after shutdown |
| Secret scanning | `gitleaks git --redact --verbose --log-opts="--all" .` and `gitleaks dir --redact --verbose .` from repository root | History: 5 commits / ~302.05 KB / 209 ms, no leaks found; working tree: ~609.45 KB / 307 ms, no leaks found |

Not verified: the DDL was never applied to a MySQL server; server version validation, advisory locking, DIRTY recovery and generated-column uniqueness are covered by mocks and static inspection only. An isolated synthetic `*_test` database and explicit approval would be required for integration verification. The critical-scenario catalogue at the top of this document remains to be automated in Step 11.

## Step 11 Group 2 — frontend unit/component tests (completed)

Approved scope: a dedicated `client/vitest.config.js` (Vitest 5.1.2, jsdom 29.1.1, jest-dom setup, OXC automatic JSX runtime), `test` and `test:watch` scripts, and three tests each for the public home and admin dashboard routes. No application source, backend files, architecture, Playwright, coverage tooling, ESLint or Prettier changes. All fixtures are synthetic.

| Check | Command / context | Actual result |
|---|---|---|
| Install | `npm install` in `client/` (lockfile update) | Added 74 packages, audited 254 packages, `found 0 vulnerabilities` |
| Reproducible install | `npm ci` in `client/` | Added 247 packages, audited 254 packages, `found 0 vulnerabilities` |
| Unit/component suite | `npm test` in `client/` → `vitest run` | **2 test files passed, 6 tests passed, 0 failed** (Vitest 5.1.2, 1.86 s) |
| Production build | `npm run build` in `client/` | Client 108 modules and SSR 10 modules built successfully; CSS 8.15 kB; client and SSR outputs regenerated |
| Dependency audit | `npm audit` in `client/` | `found 0 vulnerabilities`; no fixes applied |
| Dependency tree | `npm ls --depth=0` in `client/` | Exactly 16 direct dependencies at pinned versions (10 original plus 6 test tools) |
| Whitespace | `git diff --check` from repository root | Exit 0, no output |

Test coverage: public home renders loader-driven verification data, navigation links and the skip link; clicking the admin link navigates to the admin placeholder; the real `loader()` and `meta()` contracts are asserted directly. Admin dashboard renders the verification status, development warning and back link; the real `clientLoader()` and `meta()` contracts are asserted directly; `HydrateFallback` renders its fallback marker.

Limitations: React Router's `createRoutesStub` does **not** execute a stub route's `clientLoader` (verified in its installed source), so admin route rendering receives equivalent synthetic data through a stub loader while the real `clientLoader()` is unit-tested separately. Full hydration timing (`clientLoader.hydrate` and `HydrateFallback` transition) and real SSR are not exercised by jsdom tests. Route rendering with loaders initialises asynchronously, so queries use `findBy*` to await the router and avoid `act(...)` warnings. No reusable components exist yet beyond the two layouts, which are covered through the route tests. These tests do not replace the critical-scenario catalogue above, API integration tests or browser E2E.

## Step 12 Group A — foundation verification (read-only, completed 2026-12-19)

Coverage clarification: the backend `npm test` suite ran 71 tests across 15 suites, all passing (six `node:test` unit files plus the loopback API integration file, using injected mocks and synthetic config); the frontend `npm test` ran 6 tests across 2 Vitest/React Testing Library files, all passing; the client production build succeeded with 108 client and 10 SSR modules. `npm audit` reported 0 vulnerabilities in root, `client/` and `server/`. Full-history Gitleaks (11 commits) and working-tree Gitleaks scans found no leaks. GitHub Actions succeeded on the PR #9 head and on `main` (run 50372773068, all 15 steps).

Not covered: Supertest API integration tests, browser E2E (Chromium/Firefox/WebKit), accessibility automation and Lighthouse, live MySQL migration execution, deployment smoke tests, comprehensive security verification and production readiness. The jsdom route tests do not exercise full hydration timing or real SSR; see the limitations above and in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

## Milestone 02 Group G4 — session foundation tests (implementation complete, 2026-12-20)

Approved scope: five new `node:test` unit files (session config, strict cookies, `admin_sessions` repository, session service, session middleware), one loopback integration file, an explicit test-script update and documentation only. No new dependency, migration, endpoint, Supertest or live database. All fixtures are synthetic; keys are fixed synthetic buffers, TOTP secrets are generated locally and no plaintext token is stored in test fixtures.

| Check | Command / context | Actual result |
|---|---|---|
| Syntax | `node --check` on 12 backend files (5 new sources, `app.js`, 6 new tests) | Exit 0, no output |
| Backend suite | `npm test` in `server/` | **175 tests, 175 pass, 0 fail** across 34 suites; 51 new G4 tests (45 unit, 6 loopback integration), including the F-01 production-Secure and F-05 monotonic-activity regressions |
| Lint | `npm run lint` at root | Exit 0, zero errors and zero warnings |
| Format | `npm run format:check` at root | Initially flagged 7 new files; after `prettier --write` on those approved files, "All matched files use Prettier code style!", exit 0 |
| Whitespace | `git diff --check` | Recorded in the final handover; no whitespace error |

Coverage: pending challenges persist a hash only and cannot authenticate; TOTP failure, expiry, wrong purpose, foreign challenge and inactive admin are rejected without consuming; successful pending-to-authenticated transition replaces the hash, sets a 12-hour absolute expiry and issues a cookie only after the database work; concurrent/replayed verification yields one winner; inactivity cutoff and absolute-expiry boundaries, failed conditional touch, rotation conflicts and revocation are exercised. Cookie tests cover parsing, duplicates, malformed/oversized headers, Secure attributes and clearing, including a production-Secure regression using validated G2 configuration and rejection of insecure explicit options under an https origin. Middleware tests assert safe DTOs and error forwarding. Loopback tests verify the full cookie flow through real middleware with an in-memory repository, plus health/404 regressions and injected-middleware backward compatibility.

Limitations: repository SQL is verified by injected-connection mocks, not a real MySQL server; the in-memory repository mirrors the conditional guards but cannot prove real isolation/concurrency or DDL compatibility. No live migration, live MySQL, Supertest, browser E2E, accessibility automation, deployment or production data was involved. At G4 completion, authentication endpoints, CSRF/origin enforcement and throttling remained to be tested in later slices; see the G5-A/G5-B/G5-C section below.

## Milestone 02 Groups G5-A, G5-B and G5-C — authentication tests (implementation complete)

G5-C validated baseline at completion: `npm test` in `server/` → **244 tests, 244 pass, 0 fail** across 45 suites; `npm run lint` and `npm run format:check` at root pass; `node --check` on modified/new JavaScript and `git diff --check` pass. No new test framework or dependency was introduced; `server/package.json` lists all test files explicitly because Node v24.11.1 does not support directory-form `node --test`.

| Group | Files / commands | Coverage |
|---|---|---|
| G5-A | `node --test tests/unit/admins-repository.test.js tests/unit/auth-login-attempts-repository.test.js tests/unit/auth-throttle.test.js` (26 tests) | Parameterized SQL and UTC binding; 5/15/15 lockout, namespace isolation, F-R1 locked-row preservation, F-R2 bounded duplicate-key/deadlock/lock-wait-timeout recovery, snapshot-guarded reset and fail-closed exhaustion |
| G5-B | `node --test tests/unit/auth-validators.test.js tests/unit/csrf.test.js tests/unit/auth-service.test.js` (27 tests) | Strict validators, dummy Argon2id for unknown/inactive admins, account/IP and TOTP throttling, exact critical TOTP sequence with F-R3 checks, CSRF HMAC/binding/rotation/Origin/Fetch Metadata/Content-Type, full loopback endpoint flow, safe DTOs, `Retry-After`, `no-store` |
| G5-C Group B | `node --test tests/integration/auth-flow.test.js` (16 tests) | End-to-end composition through `createAuthStack()` and `createApp()` with synthetically injected repositories: `AUTH_ENABLED` policy including production `startServer()` fail-closed before build loading/listen and exact `process.env` restoration, required security keys, `app.locals.config` secret isolation, shared CSRF key/Secure-cookie derivation, CSRF-before-`express.json()` ordering, `/api/v1/auth` scoping and deny-by-default unknown paths, full login/TOTP/logout lifecycle with cookie-order assertions (G4 clear preceding issued `visco_session`), F-B4 defensive clearing without CSRF rotation, `429 Retry-After`, health/404 backward compatibility |

Group B integration tests use real G3 cryptographic primitives, G4 session service and middleware, G5-A throttling, and G5-B CSRF/auth services/controllers/router; only the repository/database boundary is faked with synthetic state machines mirroring the SQL conditional guards. No MySQL pool or connection is created in these tests; `AUTH_ENABLED=true` fixtures supply synthetic `DB_*` values and unreachable `DB_HOST`/`DB_PORT` to prove no database connection is established.

Not covered / deferred: no live MySQL migration execution or SQL transaction/concurrency verification (F-03); no direct `dbPool.getPool()`/`ping()` instrumentation (the singleton is frozen; direct instrumentation deferred); no F-B2 bounded concurrent TOTP lockout-race test; no Supertest, browser E2E, accessibility/Lighthouse automation, staging or deployment validation; no production secrets or data.

## Milestone 02 Group G6 — active administrator session revalidation tests (implementation complete)

G6 validated baseline at completion: `npm test` in `server/` → **255 tests, 255 pass, 0 fail** across 46 suites; focused `node --test tests/unit/admin-sessions-repository.test.js tests/unit/session-service.test.js tests/integration/session.test.js tests/unit/auth-service.test.js tests/integration/auth-flow.test.js` → **69 tests, 69 pass, 0 fail**; root `npm run lint`, `npm run format:check`, `node --check` on modified JS and `git diff --check` pass.

Coverage: `INNER JOIN admins` active/deactivated predicates and unchanged parameter arrays across the four guarded SQL statements; affected-row behavior on inactive/deactivated admins; `revokeInactiveByTokenHash()` predicate checks and parameter order; best-effort `revokeIfInactive()` invoked only on failed resolution or failed touch (never on the successful one-`SELECT`/one-`UPDATE` path), read-gated by `findByTokenHash()` so arbitrary invalid tokens never issue a revocation `UPDATE`, never revoking pending, expired, revoked or active-admin sessions, and swallowing cleanup failures; middleware cookie clearing and session-bound CSRF invalidation on deactivation; synthetic full authentication lifecycle with deactivation, lazy revocation and no resurrection after reactivation; reactivation-without-intervening-request limitation documented in [SECURITY.md](SECURITY.md) and [DECISIONS.md](DECISIONS.md).

Limitations: repository SQL and concurrency remain verified by injected-connection mocks and synthetic in-memory repositories with admin active state, not live MySQL (F-03); deactivation is simulated via synthetic fixtures because no admin-management endpoint exists; F-04, F-06 and F-B2 remain deferred.

## Milestone 02 Group G8 — usable admin bootstrap and M2 closure validation (implementation complete)

Current validated baseline: `npm test` in `server/` → **261 tests, 261 pass, 0 fail** across 48 suites; `npm test` in `client/` → **9 tests, 9 pass, 0 fail** across 3 files; `npm run build` in `client/`, `npm run lint` and `npm run format:check` at root, `node --check` on modified/new JS and `git diff --check` pass. CI runs these suites, build, lint, format and Gitleaks with no configuration change.

Coverage: first-admin repository SQL (`GET_LOCK('visco_first_admin', 5)` → `COUNT(*)` → conditional `INSERT ... WHERE NOT EXISTS` → `RELEASE_LOCK` on one connection) and fail-closed lock acquisition; single-use 5-minute `initial_enrollment` invitation ownership, email/password verification, expiry, replay rejection and secret non-exposure; G1 Transaction A (invitation consumption + encrypted secret + confirmation challenge) and Transaction B (enrollment confirmation + challenge consumption) rollback behavior via a commit-on-success fake transaction; CSRF/Origin/Fetch Metadata enforcement on enrollment endpoints; full enrollment → login → TOTP → session → logout lifecycle; Vitest/React Testing Library coverage for login/enrollment forms, CSRF token rotation across steps, authenticated dashboard rendering and unauthenticated admin redirect.

Not covered / deferred: no live MySQL migration/SQL/transaction/concurrency execution (F-03), no Supertest, browser E2E, accessibility automation, staging or deployment; no enrollment endpoint throttle (F-G8-3); stale public placeholder copy (F-G8-4); CLI stdout invitation exposure (F-G8-5); `RELEASE_LOCK` failure edge case; F-04, F-06 and F-B2 remain deferred. The 5-minute enrollment invitation has no reissue command.

## Milestone 03 UI Group M3-UI-1 — category, equipment and pricing admin UI tests (implementation complete)

Validated baseline: `npm test` in `client/` → **22 tests, 22 pass, 0 fail** across 8 files; `npm test` in `server/` → **375 tests, 375 pass, 0 fail** across 71 suites; `npm run build` in `client/`, `npm run lint` and `npm run format:check` at root, `node --check` on new/modified JS and `git diff --check` pass. Two transient pre-existing flaky assertions in unrelated server auth/CSRF tests were observed under repeated parallel full-suite runs; isolated files passed and the final full suite passed 375/375.

Coverage: shared `catalogue-client.js` CSRF cookie reading, same-origin GET query parameters, write headers/JSON bodies and safe API/network error mapping; `RatesEditor` add/edit/remove and validation error rendering; admin categories screen loading, client-side name validation, create payload, top-level reorder (`parentId: null`) and archive guard error display; admin equipment screen loading, Pricing link, inquiry-only creation, exact decimal rates creation (`"1500.00"`), edit PATCH payload and archive; admin equipment pricing screen loading, empty-rate validation, exact decimal save (`"1500.00"`), archived read-only mode and invalid-ID handling; admin dashboard navigation links and unauthenticated redirect regression. Practical loopback HTTP workflow verification drove the real `client/app/lib/catalogue-client.js` through the real Express + auth/CSRF + catalogue stack (synthetic repositories, per-response CSRF cookie rotation) covering login/TOTP, category create/reorder/patch, equipment create/search/patch/archive, pricing GET/PUT exact decimals and `409 CATEGORY_IN_USE` / `409 ARCHIVED_RECORD` guards.

Not covered / deferred: no live MySQL migration/SQL/transaction/concurrency execution (F-03), no live Cloudinary calls, no browser E2E or accessibility automation, no staging or deployment validation; specification-template, equipment-specification, media and featured admin UI tests remain for M3-UI-2.
