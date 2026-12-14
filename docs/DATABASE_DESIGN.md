# Database design
The following 24 tables are the approved conceptual baseline. Physical DDL, indexes, constraints and the initial migration were approved and implemented in Step 10 (`database/migrations/0001_initial_business_schema.up.sql`); the resolved physical decisions are recorded below.

| Table | Purpose / key relationships |
|---|---|
| admins | Individual trusted administrator accounts |
| admin_sessions | Persistent revocable sessions linked to admins |
| admin_recovery_codes | Hashed single-use codes linked to admins |
| password_reset_tokens | Hashed expiring tokens linked to admins |
| categories | Self-referencing parent category, maximum two levels |
| equipment | Category FK, tracking mode, pricing mode, featured order, archive status |
| equipment_images | Equipment FK, public URL and provider public ID, order |
| equipment_pricing | Equipment FK, period, amount, active flag |
| specification_templates | Category FK, name, type, unit, required, order |
| equipment_specifications | Equipment FK, optional template FK, typed value/custom specification |
| equipment_units | Equipment FK, unique asset ID, status |
| equipment_stock | Equipment FK, bulk counts by status |
| inventory_movements | Equipment/unit reference, quantity/status change, actor, time |
| maintenance_records | Equipment/unit reference, quantity, schedule, service history |
| financial_categories | Custom income/expense categories |
| financial_transactions | Category, amount, direction, payment method, date, optional maintenance link, void status |
| financial_attachments | Transaction FK, private storage reference |
| website_sections | Predefined content sections |
| business_settings | Contact and business configuration |
| promotional_banners | Managed promotional content |
| testimonials | Managed customer testimonials |
| faqs | Managed questions and answers |
| seo_metadata | Metadata per supported public page/entity |
| audit_logs | Actor, action, entity, redacted before/after values, timestamp |

## Integrity requirements
- Foreign keys and explicit deletion policies; preserve historical records.
- Unique equipment/period rate; positive monetary values using DECIMAL, never floating-point accounting.
- Exactly one inventory tracking mode per listing; prevent mixed-mode writes and negative counts.
- Lock or atomically update affected stock within transactions; test concurrent requests.
- Maintenance records include type, title, description, affected quantity, optional unit, scheduled/started/completed dates, next service, provider, cost, status, notes, creator and timestamps.
- Paid maintenance expense integration must be idempotent: at most one active, non-void expense transaction per maintenance record, enforced by the generated-column uniqueness guard. Voided records are retained. Partial payments and multiple active expenses are out of scope.
- Audit writes accompany business mutations; redact secrets and private content.
- Protect last active admin even under concurrent changes.
- Physical decisions resolved in Step 10: UTC `DATETIME(6)` timestamps, `DECIMAL(12,2)` for LKR money and `DECIMAL(20,6)` for measurements, `BIGINT UNSIGNED AUTO_INCREMENT` IDs, targeted indexes, CHECK-enforced status values, no database-level retention purge (archive/void/deactivate instead), and forward-safe migrations with DIRTY-state detection rather than automatic rollback. See [ADR-0003](adr/0003-physical-schema-and-migrations.md).

## Relationship summary
Categories → equipment → images/prices/specifications/units/stock/movements/maintenance. Categories → templates → specifications. Maintenance → at most one active expense transaction; financial categories → transactions → attachments. Admins → sessions/recovery/reset tokens and actor references.

## Implemented physical schema (Step 10)

The initial migration defines exactly the 24 tables above in foreign-key dependency order. All tables use InnoDB and utf8mb4, with `DATETIME(6)` UTC defaults via `DEFAULT (UTC_TIMESTAMP(6))`. Every foreign key uses `RESTRICT` for business history or `SET NULL` for optional actor/entity references; there is no `ON DELETE CASCADE`. Equipment specifications use one table with typed nullable value columns and a CHECK that exactly one value column is populated and matches `value_type`; detached templates preserve copied `custom_name`/`custom_unit` values. `seo_metadata.page_key` is unique and has no entity foreign keys at this stage. The infrastructure ledger (`schema_migrations` and `schema_migrations_state`) is owned by the migration runner and is not part of this migration.

Verification was static parsing and mocked unit tests only; the DDL was not executed against a MySQL server. Service-layer rules (two-level category limit, derived availability/overdue, atomic stock transitions, last-active-admin protection, audit immutability) remain for later slices.
