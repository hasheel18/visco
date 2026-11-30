# Security
Mandatory session-based admin authentication and TOTP 2FA. Proposed defaults: Argon2id passwords minimum 15 characters, throttling after five failures, 30-minute inactivity and 12-hour absolute expiry, no remember-me. Regenerate sessions at authentication boundaries; revoke on password change, recovery and deactivation. Persistent MySQL session store; verify revocation support.

Use HTTPS, HttpOnly/Secure/SameSite cookies, CSRF tokens and origin checks, server-side authorization, Helmet/CSP, input validation, parameterized SQL, least privilege and rate limits. Same-origin topology preferred. Never rely on frontend route guards alone.

First admin via secure CLI. Existing admins create/deactivate accounts; new admins enroll and verify TOTP before dashboard access. Encrypt TOTP secrets; hash single-use recovery codes and expiring reset tokens. Password reset via email must not bypass 2FA. Password plus recovery code enables re-enrollment; admin-assisted recovery requires identity verification; emergency authorized CLI recovery. Revoke old credentials and sessions; audit recovery.

Public equipment images: proposed JPEG/PNG/WebP, 10 MB maximum, content validation, metadata removal, controlled upload and cleanup. Private receipts: proposed JPEG/PNG/PDF, 10 MB, malware screening, authenticated access and short-lived signed links; provider/scanner pending. Never expose private receipts publicly.

Redact credentials, tokens, financial details and sensitive data from logs and external monitoring. Separate environment secrets. Audit append-only through application. Review OWASP Top 10/ASVS, npm audit, Dependabot and authorized ZAP scans. No unresolved critical vulnerabilities at release.

Backups: daily database, weekly media/private attachments and before major changes; proposed retention daily 7 days, weekly 4 weeks, monthly 6 months. Encrypt and store independently offsite. Alert on failure; test restores monthly. Proposed RPO 24h for DB and RTO 4h; media recovery point differs with weekly schedule. No backups in GitHub.
