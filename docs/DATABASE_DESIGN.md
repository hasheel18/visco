# Conceptual database design
Physical DDL, indexes, constraints and migrations are not yet approved. The following 24 tables are the conceptual baseline.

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
- Paid maintenance expense integration must be idempotent; decide exact uniqueness and partial-payment policy before implementation.
- Audit writes accompany business mutations; redact secrets and private content.
- Protect last active admin even under concurrent changes.
- Define time zone, money precision, IDs, indexes, status transitions, retention and migration rollback policy before physical schema approval.

## Relationship summary
Categories → equipment → images/prices/specifications/units/stock/movements/maintenance. Categories → templates → specifications. Maintenance → optional financial transaction linkage; financial categories → transactions → attachments. Admins → sessions/recovery/reset tokens and actor references. Exact cardinalities for financial integration remain pending.
