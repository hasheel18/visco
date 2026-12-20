# Security
Mandatory session-based admin authentication and TOTP 2FA. Proposed defaults: Argon2id passwords minimum 15 characters, throttling after five failures, 30-minute inactivity and 12-hour absolute expiry, no remember-me. Regenerate sessions at authentication boundaries; revoke on password change, recovery and deactivation. Persistent MySQL session store; verify revocation support.

Use HTTPS, HttpOnly/Secure/SameSite cookies, CSRF tokens and origin checks, server-side authorization, Helmet/CSP, input validation, parameterized SQL, least privilege and rate limits. Same-origin topology preferred. Never rely on frontend route guards alone.

First admin via secure CLI. Existing admins create/deactivate accounts; new admins enroll and verify TOTP before dashboard access. Encrypt TOTP secrets; hash single-use recovery codes and expiring reset tokens. Password reset via email must not bypass 2FA. Password plus recovery code enables re-enrollment; admin-assisted recovery requires identity verification; emergency authorized CLI recovery. Revoke old credentials and sessions; audit recovery.

## Implemented session foundation (Milestone 02 Group G4)

The session foundation is implemented on `integration/m2-1` with no new dependencies: a pending `admin_sessions` row stores only the SHA-256 hash of the signed five-minute challenge and cannot authenticate. G3 challenge/TOTP verification plus an active-admin check atomically consumes the pending row and replaces its hash with a fresh session hash inside the G1 transaction helper, setting TOTP verification, activity and 12-hour absolute expiry; the authenticated cookie is issued only after the database transition succeeds. Replayed or concurrent verification produces one authenticated session. The custom middleware enforces 30-minute inactivity and 12-hour absolute expiry, never extends absolute expiry on activity, and uses conditional updates so activity writes cannot overwrite revocation or revive expired sessions. Cookies are HttpOnly, SameSite=Lax, host-only, session-scoped (no Max-Age/Expires when issued) and Secure in production; cookie options are derived from the validated G2 configuration so an https origin cannot issue insecure cookies and a missing validated origin fails closed. Activity updates use `GREATEST(last_activity_at, ?)` so older overlapping timestamps cannot move activity backwards. Manual strict parsing rejects duplicate and malformed headers. G2 `PUBLIC_ORIGIN` and `TRUST_PROXY` are respected; only a non-secret five-field DTO reaches the request, and no token, hash or key reaches locals, responses or logs.

This foundation does **not** provide authentication endpoints, CSRF/origin enforcement, login throttling, recovery, admin management or audit records; those remain proposed/required controls for later approved slices. All verification was mocked/static with synthetic fixtures; no live MySQL, production data or deployment was involved.

Public equipment images: proposed JPEG/PNG/WebP, 10 MB maximum, content validation, metadata removal, controlled upload and cleanup. Private receipts: proposed JPEG/PNG/PDF, 10 MB, malware screening, authenticated access and short-lived signed links; provider/scanner pending. Never expose private receipts publicly.

Redact credentials, tokens, financial details and sensitive data from logs and external monitoring. Separate environment secrets. Audit append-only through application. Review OWASP Top 10/ASVS, npm audit, Dependabot and authorized ZAP scans. No unresolved critical vulnerabilities at release.

Backups: daily database, weekly media/private attachments and before major changes; proposed retention daily 7 days, weekly 4 weeks, monthly 6 months. Encrypt and store independently offsite. Alert on failure; test restores monthly. Proposed RPO 24h for DB and RTO 4h; media recovery point differs with weekly schedule. No backups in GitHub.

## Repository security and governance

The developer is the business owner and has authorized public GitHub repository visibility. Public visibility does not grant unrestricted commercial reuse or redistribution rights. Visco's own content is **Proprietary — All Rights Reserved**, subject to applicable legal rights and GitHub's terms; existing third-party licenses remain in force for their respective components. The approved copyright holder is **Dhanusha Hasheel** and the approved license text is in the root [LICENSE](../LICENSE) file, created 2026-11-30.

Preliminary repository inspection (developer-reported, **not** a comprehensive secret scan):

- Local Git history filename inspection found only the expected documentation files and `.gitignore`.
- Git ignore rules were reviewed.
- A preliminary credential-pattern inspection of `HEAD` returned no matching patterns.
- A preliminary credential-pattern inspection of the working directory returned no matching patterns.

These checks do **not** guarantee the repository is free of secrets. Never commit secrets, production data, backups, private receipts or credentials to Git; treat exposure in Git history as a release blocker. See push protection below.

Dedicated local secret scanning (developer-reported, actual executed results):

The developer installed **Gitleaks v8.30.1** through WinGet as a **local development security tool**. Gitleaks is **not** an application dependency: it was not added to the project's `package.json`, runtime or build toolchain. Automated secret scanning was added to CI in Step 11 Group 4 through the pinned `gitleaks/gitleaks-action@v3.0.0` in `.github/workflows/ci.yml`; PR comments, artifact upload and job summary are disabled and the workflow does not expose repository secrets to PR code.

| Scan | Command | Scope / timing | Result |
|---|---|---|---|
| Git history | `gitleaks git --redact --verbose --log-opts="--all" .` | 1 commit; 26,118 bytes; 261 ms | No leaks found |
| Working directory | `gitleaks dir --redact --verbose .` | 59,877 bytes; 22.2 ms | No leaks found |

These are the actual results reported by the developer from locally executed scans. This dedicated scanning is distinct from the preliminary pattern inspection above and reduces risk, but it does **not** guarantee the repository is free of secrets. Staged Gitleaks scans passed according to developer confirmation. A CI secret scan was added in Step 11 Group 4 and passed on GitHub on the PR #9 head and `main` push (see [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md)); the Gitleaks reordering was merged through PR #10 (`f04b9f7`) and confirmed operational by PR-head check `155744129307` and `main` run `50475103887` (all 15 steps; Gitleaks step 3 immediately after checkout and before Node.js setup). Manual staged Gitleaks scanning was required until that confirmation; any change to that requirement needs an explicit developer decision.

Branch protection: creation of the `main` ruleset is developer-confirmed. Intended rules: require pull requests, restrict deletions, block force pushes, zero required approvals for solo development, require conversation resolution and no bypass actors. The configuration was reviewed and the normal pull request workflow verified through the first pull request (#1, squash-merged as `b395896`); individual branch-protection restrictions have **not** been independently enforcement-tested and must not be treated as verified controls. A CI workflow was added in Step 11 Group 4; making it a required branch-protection status check remains a pending admin action, so manual gates still apply until then.

GitHub security features (developer-reported):

| Status | Features |
|---|---|
| Enabled | Private vulnerability reporting; dependency graph; Dependabot alerts; Dependabot security updates; grouped security updates; Secret Protection; push protection |
| Disabled | AI Scan; agentic autofix; Copilot Autofix (developer confirmation) |
| Deferred to Step 11 | CodeQL; Dependabot version updates; required CI status checks in branch protection |

CI quality gates (lint, format check, tests, build and secret scan) were implemented in Step 11 Group 4 and passed on the PR #9 head and `main` push; all 15 steps of the `main` run succeeded. Those results apply to the earlier workflow revision; PR #10 (`f04b9f7`) completed Step 11 Group 4 by moving Gitleaks immediately after checkout, and was verified by PR-head check `155744129307` and `main` run `50475103887` with all 15 steps succeeding, including Gitleaks at step 3 before Node.js setup. PR #10 is not the Group C closure PR. They are **not** enforced as required branch-protection status checks. Step 12 Group A additionally verified the full-history Gitleaks scan (11 commits, no leaks found), the working-tree scan (no leaks found) and three `npm audit` runs (0 vulnerabilities each). GitHub Dependency Review remains deferred by explicit developer approval — an approved deviation from `ENGINEERING_STANDARDS.md` §10 and `DEPLOYMENT.md`. The CI workflow does not depend on or assume that Dependabot alerts are enabled, and does not treat them as a confirmed control.

Human review during solo development means developer self-review and explicit approval; it does not constitute independent peer review. AI-generated reviews are advisory only. Engineering process and CI gate policy are authoritative in [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md); rationale is in [ADR-0002](adr/0002-public-github-repository.md).
