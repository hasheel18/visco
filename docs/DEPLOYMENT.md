# Deployment
Hybrid CI/CD: local feature branch → reviewed push → GitHub Actions lint/tests/build/security checks → merge verified main → automatic staging deployment → E2E/manual verification → explicit production approval → deploy → smoke tests and monitoring.

Branches: main, feature/*, fix/*, hotfix/*, docs/*. Use pull requests, protected main where plan permits, Git tags and semantic versioning. No automatic production release. Verify private repository plan supports required controls; use manual gates if unavailable.

Separate local/staging/production databases, credentials and storage. Hosting/domain/budget deferred. Docker is a candidate, not approved dependency. Before release verify tests, build, security, staging, migrations, backup, secrets, rollback plan and approval. After deployment verify public and admin smoke tests. Application rollback does not automatically reverse database changes; use tested compatible migrations and recovery procedures. Configure HTTPS, DNS, health checks and alerts before launch.
