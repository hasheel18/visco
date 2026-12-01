# Decision register
## Confirmed planning choices
- Single vendor, inquiry-only rental business; public site plus secure admin; no customer accounts or rental transaction module.
- Hybrid individual/bulk inventory; flexible rates; two-level categories; category specification templates; advanced maintenance and cashbook; equal-permission multiple admins; structured CMS; detailed audit.
- JavaScript stack: React/Vite/Tailwind, Node/Express, MySQL/mysql2; modular monolith, single repo, public SSR, Cloudinary public media.
- Step 08 frontend implementation: independent `client/package.json` and `client/package-lock.json` with pinned exact versions, **no npm workspaces**; manual JavaScript initialization; React Router framework mode with configuration-based routing; global SSR with public server loaders and a client-oriented admin placeholder; Tailwind CSS v4 with Vite plugin and explicit `source(none)` + `@source "../"` after a verified CSS source-detection discrepancy. See [TECH_STACK.md](TECH_STACK.md) and [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).
- Temporary Step 08 items: `client/public/favicon.svg` is a foundation favicon, not final branding; `@react-router/serve@8.5.3` is a temporary devDependency for local production-build preview and is due for removal when Express is introduced in Step 09. Express integration across the client/server package boundary and possible duplicate `react-router` installations remain an unverified risk. The admin route is an unauthenticated local placeholder; client rendering and `noindex` are not access controls. Automated testing and CI/CD remain deferred to Step 11.
- Cinematic hybrid homepage, grid/list catalogue, product-focused details, SaaS admin, balanced animations, light/dark, mobile-first.
- Session auth, mandatory TOTP, hybrid recovery, advanced hybrid backups, production-grade security.
- Vertical slices, hybrid scheduling, phased releases.
- Human-supervised OpenCode, free-only models — primary Hy4 flash Free (Default), secondary DeepSeek V4.1 Flash Free — hybrid structured context. Free-only AI model usage is the approved policy; paid model usage requires a formal revision or superseding ADR approved by the developer; see [ADR-0001](adr/0001-free-only-ai-models.md).
- Comprehensive hybrid testing, hybrid CI/CD, comprehensive lightweight monitoring.
- Gitleaks v8.30.1 (installed via WinGet) is a local development security tool for secret scanning, **not** an application dependency; dedicated local Git history and working directory scans reported no leaks found. Automated secret scanning in CI is deferred to Step 11; see [SECURITY.md](SECURITY.md).
- Developer is the business owner; public GitHub visibility is owner-authorized. Visco content is Proprietary — All Rights Reserved with copyright holder Dhanusha Hasheel; the approved license text is in the root [LICENSE](../LICENSE) file. Licensing is subject to applicable legal rights, GitHub's terms and existing third-party licenses; public visibility grants no unrestricted commercial reuse or redistribution rights. See [SECURITY.md](SECURITY.md) and [ADR-0002](adr/0002-public-github-repository.md).

## Pending validation / decisions
Hosting/domain/budget; provider privacy and long-term free usage reliability (unverified); backend dependency versions and Docker; SSR/Express integration (including cross-package dependency resolution and possible duplicate `react-router` instances) and cookie topology; admin authentication/authorization design; physical schema and API contracts (OpenAPI is the proposed contract standard; exact version, tooling and dependencies pending evaluation and approval during API setup); SMTP; private receipts/scanner; offsite backup provider; retention and financial edge cases; official logo, contacts, location, actual equipment and verified business content; individual branch-protection restrictions have not been independently enforcement-tested (configuration reviewed and normal pull request workflow verified through PR #1 — see SECURITY.md); staged secret scanning remains a mandatory manual gate for future applicable commits until automated CI integration (staged Gitleaks scans passed per developer confirmation, not a guarantee); integration of automated secret scanning into CI; mandatory automated CI status checks, CodeQL and Dependabot version updates (Step 11); operational targets and weekly availability. Do not treat pending items as verified.

## Recorded architecture decisions

- [ADR-0001: Free-only AI models with human supervision](adr/0001-free-only-ai-models.md) — approved 2026-11-30.
- [ADR-0002: Public GitHub repository](adr/0002-public-github-repository.md) — approved 2026-11-30.

## Recorded license decision

- Proprietary — All Rights Reserved; approved copyright holder: **Dhanusha Hasheel**. The approved license text is in the root [LICENSE](../LICENSE) file, created 2026-11-30. Public visibility grants no unrestricted reuse or redistribution rights; third-party licenses remain separate.

## Decision entry template
ID/date; status (proposed/approved/superseded); context; options; decision; rationale; consequences; approver.
