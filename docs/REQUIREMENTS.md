# Requirements
## Public functional requirements
| ID | Requirement |
|---|---|
| P01 | Homepage |
| P02 | Equipment catalogue |
| P03 | Categories |
| P04 | Search and filters |
| P05 | Equipment details |
| P06 | Rental pricing |
| P07 | Derived availability status |
| P08 | WhatsApp inquiry |
| P09 | Direct telephone calls |
| P10 | Contact information |
| P11 | About us |
| P12 | Google Maps integration |
| P13 | Testimonials |
| P14 | FAQ |
## Admin functional requirements
| ID | Requirement |
|---|---|
| A01 | Secure login with mandatory TOTP |
| A02 | Dashboard overview |
| A03 | Equipment management |
| A04 | Category management |
| A05 | Image management |
| A06 | Pricing management |
| A07 | Availability management through inventory |
| A08 | Inventory quantity management |
| A09 | Featured equipment management |
| A10 | Testimonials management |
| A11 | FAQ management |
| A12 | Business settings |
| A13 | Structured website content management |
| A14 | Maintenance management |
| A15 | Revenue and expense tracking (cashbook) |
| A16 | Activity logs |
| A17 | Report export |
## Non-functional requirements
Mobile responsiveness; SEO; performance; security; backup/recovery; usability; accessibility; maintainability; scalability; cross-browser compatibility; low operating costs; high availability; PWA installability; dark mode. No offline business functionality.

## Business rules
- Categories support two levels maximum; prevent cycles and deletion while referenced.
- Listings use either individual asset IDs or bulk stock. Statuses: available, rented out, maintenance. No negative stock. Availability is derived, not independently edited. Log adjustments.
- Pricing supports optional hourly, daily, weekly and monthly rates or inquiry-only mode. Positive active rates only; one rate per period. LKR is the proposed currency.
- Category specification templates and custom specifications support type, unit, required flag and display order.
- Maintenance supports scheduled, ongoing, completed and overdue views (overdue derived), history, next service, provider, notes and cost. Start/complete adjusts eligible inventory atomically. Record paid expense once in cashbook.
- Cashbook supports custom categories, cash/bank transfer, private receipts, date filters, daily/weekly/monthly/yearly summaries and CSV/PDF. Net cash flow is not profit. Void rather than delete.
- Multiple trusted admins have equal permissions; no public registration; protect last active admin.
- CMS uses predefined sections, banners, testimonials, FAQ, settings and SEO metadata; no arbitrary HTML/JS.
- Audit history is append-only through the application, searchable and exportable; redact secrets. Archive equipment/categories, preserve maintenance and deactivate admins.
## Exclusions
Customer accounts, customer/NIC records, rental transactions, online payments, invoices, deposits, return tracking, payment tracking, offline functionality.
