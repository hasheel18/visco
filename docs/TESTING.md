# Testing strategy
Comprehensive hybrid testing: Vitest unit tests, React Testing Library components, Supertest API integration with isolated MySQL, Playwright critical E2E (Chromium, Firefox, WebKit), manual browser/device tests, authorized OWASP ZAP, Lighthouse, axe-core, business acceptance and recovery tests. GitHub Actions runs required checks.

Critical scenarios: invalid password/OTP denied; recovery codes single-use; unauthenticated finance access denied; last admin protected; negative/concurrent stock updates rejected; maintenance stock unavailable; inactive rates hidden; exact cashbook calculations; no duplicate maintenance expenses; private receipt access denied; audit immutable via UI/API; successful backup restore; correct WhatsApp prefill.

Targets: all critical workflows pass; at least 80% critical business logic coverage; zero known unresolved critical vulnerabilities; Lighthouse performance 90+, SEO/accessibility 95+; LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 (field targets at 75th percentile when data exists); WCAG 2.2 AA. Scores do not prove compliance. Use synthetic data and separate environments. Record commands, results, failures and manual evidence.
