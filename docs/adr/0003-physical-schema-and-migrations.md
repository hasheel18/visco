# ADR-0003: Physical schema and migration policy

- Date: 2026-12-15
- Status: approved
- Approver: developer (business owner)

## Context

`docs/DATABASE_DESIGN.md` defined 24 conceptual tables but explicitly deferred physical DDL, indexes, constraints and migrations. Several decisions had to be resolved before physical schema approval: time zone, money precision, IDs, indexes, status transitions, retention, rollback policy, typed specification representation, and maintenance-to-finance idempotency and cardinalities. The project requires JavaScript only, no ORM, parameterized SQL, a modular monolith, and no production data or credentials in development.

## Options

- Adopt a third-party migration library or query builder for DDL management, versus a small in-repo runner using `mysql2` only.
- Represent typed specifications as JSON or as separate per-type tables, versus one table with nullable typed columns and CHECK constraints.
- Prevent duplicate maintenance expenses in the service layer only, versus a database-enforced generated-column uniqueness guard.
- Attempt transactional rollback of DDL, versus forward-safe migrations with explicit failure detection and restore-first recovery.

## Decision

- Use a custom lightweight migration runner with `mysql2`, ordered `NNNN_name.up.sql` / `.down.sql` files, a SHA-256 checksum ledger (`schema_migrations`), and a single-row state table (`schema_migrations_state`).
- Physical conventions: `BIGINT UNSIGNED AUTO_INCREMENT` IDs; InnoDB; utf8mb4; `DATETIME(6)` UTC via `DEFAULT (UTC_TIMESTAMP(6))`; `DECIMAL(12,2)` for LKR money and `DECIMAL(20,6)` for measurements; enforced CHECK constraints; targeted indexes on FKs and filter columns.
- Explicit foreign keys with `RESTRICT` for business history and `SET NULL` for optional actor/entity references; no `ON DELETE CASCADE`. History is preserved through `archived_at`, `voided_at` and `deactivated_at`; no database-level retention purge in this stage.
- Typed equipment specifications use one table with nullable `value_text`, `value_number`, `value_boolean` and `value_date` columns, a CHECK that exactly one is populated and matches `value_type`, and a boolean-domain CHECK. Detached templates retain copied `custom_name` / `custom_unit` values.
- Maintenance finance allows at most one active, non-void expense per maintenance record, enforced by a generated column that is non-null only when the record is linked, not voided and of direction `expense`, with a UNIQUE index. Voided transactions are retained; partial payments are out of scope.
- Minimum MySQL version is 8.0.16, validated from `VERSION()` before any migration. A `visco_migrations` advisory lock serializes runners. Migrations set an autocommitted in-progress marker before DDL and clear it only after the ledger insert succeeds. Failures, abandoned markers and detected partial DDL mark the database DIRTY and block further runs. No automatic rerun, rollback or repair; recovery requires explicit authorization and prefers restoring a pre-migration backup into a fresh database. Down SQL is discovered but never executed automatically.

## Rationale

These choices satisfy the approved integrity requirements without an ORM or new dependencies, keep physical decisions explicit and reviewable, and acknowledge that MySQL DDL causes implicit commits, so transactional rollback cannot be honestly claimed.

## Consequences

- The initial 24-table migration and the runner were implemented in Step 10; verification is mocked unit tests and static SQL validation only — no DDL was executed against a MySQL server.
- Cross-row business rules (two-level categories, derived availability/overdue, atomic stock transitions, last-active-admin protection, audit immutability) remain for later service-layer slices.
- Recovering a DIRTY database requires an authorized operator action and a tested restore, not an automated command.
- Runtime DML and migration DDL credentials must remain separate with least-privilege grants.
