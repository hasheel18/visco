# Testing strategy
Comprehensive hybrid testing: Vitest unit tests, React Testing Library components, Supertest API integration with isolated MySQL, Playwright critical E2E (Chromium, Firefox, WebKit), manual browser/device tests, authorized OWASP ZAP, Lighthouse, axe-core, business acceptance and recovery tests. GitHub Actions runs required checks.

Critical scenarios: invalid password/OTP denied; recovery codes single-use; unauthenticated finance access denied; last admin protected; negative/concurrent stock updates rejected; maintenance stock unavailable; inactive rates hidden; exact cashbook calculations; no duplicate maintenance expenses; private receipt access denied; audit immutable via UI/API; successful backup restore; correct WhatsApp prefill.

Targets: all critical workflows pass; at least 80% critical business logic coverage; zero known unresolved critical vulnerabilities; Lighthouse performance 90+, SEO/accessibility 95+; LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (field targets at 75th percentile when data exists); WCAG 2.2 AA. Scores do not prove compliance. Use synthetic data and separate environments. Record commands, results, failures and manual evidence.

## Step 08 foundation verification (completed; not an automated test suite)

Automated testing infrastructure (Vitest, React Testing Library, Supertest, Playwright), ESLint/Prettier and CI/CD are **deferred to Step 11**. No automated test suite exists yet; the results below are tool-observed command outputs or developer-confirmed manual checks, recorded with their source.

| Check | Source | Actual result |
|---|---|---|
| `npm ls --depth=0` / `npm ls --all` | Tool-observed | Exactly 10 approved direct dependencies at pinned versions; 57 unmet **optional** peers/platform entries only; 0 non-optional problems |
| `npm audit` | Tool-observed | `found 0 vulnerabilities` in working tree and isolated copy; no fixes applied |
| `npm ci` in isolated copy | Tool-observed | `added 173 packages, audited 180 packages`; 0 vulnerabilities; lockfile reproduced |
| `npm run build` | Tool-observed | Client (108 modules) and SSR (10 modules) builds succeeded; `build/client/assets/` and `build/server/index.js` generated |
| CSS source-detection discrepancy | Tool-observed | Automatic detection scanned `node_modules/tailwindcss/dist/lib.*` in the isolated copy (47.59 kB / 537 selectors); explicit `source(none)` + `@source "../"` restored 8,154 bytes / 37 selectors / identical SHA-256. Only the CSS artifact was compared — not all build artifacts. |
| Public SSR, admin client rendering, hydration, direct refresh, client-side navigation and smoke tests | Developer-confirmed manual checks | Successful; not independently re-executed |
| `/favicon.ico` 404 | Developer-observed and corrected | Resolved by declaring `/favicon.svg` in the root document; no ICO tool or dependency introduced; a direct manual `/favicon.ico` request still has no matching asset |

These foundation checks do **not** establish comprehensive accessibility compliance, complete security verification or production readiness. They do not replace the critical-scenario catalogue above, which remains to be automated in Step 11. Keep development servers bound to localhost (dev via `--host 127.0.0.1`; preview via shell `HOST=127.0.0.1`) and do not expose the unauthenticated admin placeholder publicly.
