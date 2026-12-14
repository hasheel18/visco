-- Visco initial business schema: exactly 24 tables, in foreign-key dependency order.
-- MySQL >= 8.0.16, InnoDB, utf8mb4, UTC DATETIME(6).
-- Infrastructure ledger tables are owned by the migration runner and are not defined here.

-- 1. admins
CREATE TABLE admins (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret_encrypted VARBINARY(255) NULL,
  totp_enrolled_at DATETIME(6) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  deactivated_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_admins_email (email),
  CONSTRAINT chk_admins_is_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 2. admin_sessions
CREATE TABLE admin_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id BIGINT UNSIGNED NOT NULL,
  session_token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  last_activity_at DATETIME(6) NOT NULL,
  revoked_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_sessions_token_hash (session_token_hash),
  KEY idx_admin_sessions_admin_id (admin_id),
  KEY idx_admin_sessions_expires_at (expires_at),
  CONSTRAINT fk_admin_sessions_admin_id FOREIGN KEY (admin_id)
    REFERENCES admins (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 3. admin_recovery_codes
CREATE TABLE admin_recovery_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_recovery_codes_code_hash (code_hash),
  KEY idx_admin_recovery_codes_admin_id (admin_id),
  CONSTRAINT fk_admin_recovery_codes_admin_id FOREIGN KEY (admin_id)
    REFERENCES admins (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 4. password_reset_tokens
CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_tokens_token_hash (token_hash),
  KEY idx_password_reset_tokens_admin_id (admin_id),
  KEY idx_password_reset_tokens_expires_at (expires_at),
  CONSTRAINT fk_password_reset_tokens_admin_id FOREIGN KEY (admin_id)
    REFERENCES admins (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 5. categories (self-reference: two-level limit enforced by the service layer)
CREATE TABLE categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_id BIGINT UNSIGNED NULL,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(150) NOT NULL,
  description TEXT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  archived_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (slug),
  KEY idx_categories_parent_id (parent_id),
  KEY idx_categories_archived_at (archived_at),
  CONSTRAINT fk_categories_parent_id FOREIGN KEY (parent_id)
    REFERENCES categories (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 6. equipment
CREATE TABLE equipment (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL,
  description TEXT NULL,
  tracking_mode VARCHAR(16) NOT NULL,
  pricing_mode VARCHAR(16) NOT NULL,
  featured_order INT UNSIGNED NULL,
  archived_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_slug (slug),
  KEY idx_equipment_category_id (category_id),
  KEY idx_equipment_archived_at (archived_at),
  KEY idx_equipment_featured_order (featured_order),
  CONSTRAINT chk_equipment_tracking_mode CHECK (tracking_mode IN ('individual', 'bulk')),
  CONSTRAINT chk_equipment_pricing_mode CHECK (pricing_mode IN ('rates', 'inquiry_only')),
  CONSTRAINT fk_equipment_category_id FOREIGN KEY (category_id)
    REFERENCES categories (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 7. equipment_images
CREATE TABLE equipment_images (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  public_url VARCHAR(500) NOT NULL,
  provider_public_id VARCHAR(255) NOT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_images_provider_id (equipment_id, provider_public_id),
  KEY idx_equipment_images_equipment_order (equipment_id, display_order),
  CONSTRAINT fk_equipment_images_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 8. equipment_pricing
CREATE TABLE equipment_pricing (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  period VARCHAR(16) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_pricing_equipment_period (equipment_id, period),
  KEY idx_equipment_pricing_active (active),
  CONSTRAINT chk_equipment_pricing_period CHECK (period IN ('hourly', 'daily', 'weekly', 'monthly')),
  CONSTRAINT chk_equipment_pricing_amount CHECK (amount > 0),
  CONSTRAINT chk_equipment_pricing_active CHECK (active IN (0, 1)),
  CONSTRAINT fk_equipment_pricing_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 9. specification_templates
CREATE TABLE specification_templates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  value_type VARCHAR(16) NOT NULL,
  unit VARCHAR(50) NULL,
  required TINYINT(1) NOT NULL DEFAULT 0,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_specification_templates_category_name (category_id, name),
  KEY idx_specification_templates_category_id (category_id),
  CONSTRAINT chk_specification_templates_value_type CHECK (value_type IN ('text', 'number', 'boolean', 'date')),
  CONSTRAINT chk_specification_templates_required CHECK (required IN (0, 1)),
  CONSTRAINT fk_specification_templates_category_id FOREIGN KEY (category_id)
    REFERENCES categories (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 10. equipment_specifications (typed values; custom name/unit survive template detachment)
CREATE TABLE equipment_specifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  template_id BIGINT UNSIGNED NULL,
  value_type VARCHAR(16) NOT NULL,
  value_text TEXT NULL,
  value_number DECIMAL(20,6) NULL,
  value_boolean TINYINT(1) NULL,
  value_date DATE NULL,
  custom_name VARCHAR(150) NULL,
  custom_unit VARCHAR(50) NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_specifications_equipment_template (equipment_id, template_id),
  KEY idx_equipment_specifications_template_id (template_id),
  CONSTRAINT chk_equipment_specifications_value_type CHECK (value_type IN ('text', 'number', 'boolean', 'date')),
  CONSTRAINT chk_equipment_specifications_single_value CHECK (
    (
      CASE WHEN value_text IS NOT NULL THEN 1 ELSE 0 END +
      CASE WHEN value_number IS NOT NULL THEN 1 ELSE 0 END +
      CASE WHEN value_boolean IS NOT NULL THEN 1 ELSE 0 END +
      CASE WHEN value_date IS NOT NULL THEN 1 ELSE 0 END
    ) = 1
    AND (
      (value_type = 'text' AND value_text IS NOT NULL) OR
      (value_type = 'number' AND value_number IS NOT NULL) OR
      (value_type = 'boolean' AND value_boolean IS NOT NULL) OR
      (value_type = 'date' AND value_date IS NOT NULL)
    )
  ),
  CONSTRAINT chk_equipment_specifications_boolean CHECK (value_boolean IS NULL OR value_boolean IN (0, 1)),
  CONSTRAINT fk_equipment_specifications_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_equipment_specifications_template_id FOREIGN KEY (template_id)
    REFERENCES specification_templates (id) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 11. equipment_units
CREATE TABLE equipment_units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  asset_id VARCHAR(100) NOT NULL,
  status VARCHAR(24) NOT NULL,
  retired_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_units_asset_id (asset_id),
  KEY idx_equipment_units_equipment_status (equipment_id, status),
  CONSTRAINT chk_equipment_units_status CHECK (status IN ('available', 'rented_out', 'maintenance')),
  CONSTRAINT fk_equipment_units_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 12. equipment_stock (bulk counts by status; negative quantities impossible)
CREATE TABLE equipment_stock (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  status VARCHAR(24) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_equipment_stock_equipment_status (equipment_id, status),
  CONSTRAINT chk_equipment_stock_status CHECK (status IN ('available', 'rented_out', 'maintenance')),
  CONSTRAINT fk_equipment_stock_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 13. inventory_movements (equipment required, unit optional)
CREATE TABLE inventory_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NULL,
  actor_admin_id BIGINT UNSIGNED NULL,
  quantity INT NOT NULL,
  previous_status VARCHAR(24) NULL,
  new_status VARCHAR(24) NULL,
  notes TEXT NULL,
  occurred_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_inventory_movements_equipment (equipment_id, occurred_at),
  KEY idx_inventory_movements_unit_id (unit_id),
  KEY idx_inventory_movements_actor_admin_id (actor_admin_id),
  CONSTRAINT chk_inventory_movements_quantity CHECK (quantity <> 0),
  CONSTRAINT chk_inventory_movements_previous_status CHECK (previous_status IS NULL OR previous_status IN ('available', 'rented_out', 'maintenance')),
  CONSTRAINT chk_inventory_movements_new_status CHECK (new_status IS NULL OR new_status IN ('available', 'rented_out', 'maintenance')),
  CONSTRAINT fk_inventory_movements_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_inventory_movements_unit_id FOREIGN KEY (unit_id)
    REFERENCES equipment_units (id) ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT fk_inventory_movements_actor_admin_id FOREIGN KEY (actor_admin_id)
    REFERENCES admins (id) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 14. maintenance_records (equipment required, unit optional)
CREATE TABLE maintenance_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  equipment_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NULL,
  created_by_admin_id BIGINT UNSIGNED NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  affected_quantity INT UNSIGNED NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL,
  scheduled_at DATETIME(6) NULL,
  started_at DATETIME(6) NULL,
  completed_at DATETIME(6) NULL,
  next_service_at DATETIME(6) NULL,
  provider VARCHAR(200) NULL,
  cost DECIMAL(12,2) NULL,
  notes TEXT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_maintenance_records_equipment (equipment_id, status),
  KEY idx_maintenance_records_unit_id (unit_id),
  KEY idx_maintenance_records_status (status, scheduled_at),
  KEY idx_maintenance_records_created_by_admin_id (created_by_admin_id),
  CONSTRAINT chk_maintenance_records_status CHECK (status IN ('scheduled', 'ongoing', 'completed')),
  CONSTRAINT chk_maintenance_records_affected_quantity CHECK (affected_quantity > 0),
  CONSTRAINT chk_maintenance_records_cost CHECK (cost IS NULL OR cost > 0),
  CONSTRAINT fk_maintenance_records_equipment_id FOREIGN KEY (equipment_id)
    REFERENCES equipment (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_maintenance_records_unit_id FOREIGN KEY (unit_id)
    REFERENCES equipment_units (id) ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT fk_maintenance_records_created_by_admin_id FOREIGN KEY (created_by_admin_id)
    REFERENCES admins (id) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 15. financial_categories
CREATE TABLE financial_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  direction VARCHAR(16) NOT NULL,
  archived_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_categories_name (name),
  CONSTRAINT chk_financial_categories_direction CHECK (direction IN ('income', 'expense'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 16. financial_transactions (one active non-void expense per maintenance record)
CREATE TABLE financial_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  maintenance_record_id BIGINT UNSIGNED NULL,
  voided_by_admin_id BIGINT UNSIGNED NULL,
  amount DECIMAL(12,2) NOT NULL,
  direction VARCHAR(16) NOT NULL,
  payment_method VARCHAR(24) NOT NULL,
  transaction_date DATETIME(6) NOT NULL,
  voided TINYINT(1) NOT NULL DEFAULT 0,
  voided_at DATETIME(6) NULL,
  active_expense_key BIGINT UNSIGNED GENERATED ALWAYS AS (
    CASE WHEN maintenance_record_id IS NOT NULL AND voided = 0 AND direction = 'expense'
      THEN maintenance_record_id ELSE NULL END
  ) STORED,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_transactions_active_expense (active_expense_key),
  KEY idx_financial_transactions_category_id (category_id),
  KEY idx_financial_transactions_maintenance_record_id (maintenance_record_id),
  KEY idx_financial_transactions_transaction_date (transaction_date),
  KEY idx_financial_transactions_voided (voided),
  KEY idx_financial_transactions_voided_by_admin_id (voided_by_admin_id),
  CONSTRAINT chk_financial_transactions_amount CHECK (amount > 0),
  CONSTRAINT chk_financial_transactions_direction CHECK (direction IN ('income', 'expense')),
  CONSTRAINT chk_financial_transactions_payment_method CHECK (payment_method IN ('cash', 'bank_transfer')),
  CONSTRAINT chk_financial_transactions_voided CHECK (voided IN (0, 1)),
  CONSTRAINT fk_financial_transactions_category_id FOREIGN KEY (category_id)
    REFERENCES financial_categories (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_financial_transactions_maintenance_record_id FOREIGN KEY (maintenance_record_id)
    REFERENCES maintenance_records (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_financial_transactions_voided_by_admin_id FOREIGN KEY (voided_by_admin_id)
    REFERENCES admins (id) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 17. financial_attachments
CREATE TABLE financial_attachments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  transaction_id BIGINT UNSIGNED NOT NULL,
  private_storage_reference VARCHAR(500) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_financial_attachments_transaction_id (transaction_id),
  CONSTRAINT fk_financial_attachments_transaction_id FOREIGN KEY (transaction_id)
    REFERENCES financial_transactions (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 18. website_sections
CREATE TABLE website_sections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  section_key VARCHAR(100) NOT NULL,
  title VARCHAR(200) NULL,
  body TEXT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_website_sections_section_key (section_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 19. business_settings (single row)
CREATE TABLE business_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  contact_phone VARCHAR(50) NULL,
  contact_email VARCHAR(255) NULL,
  whatsapp_number VARCHAR(50) NULL,
  address TEXT NULL,
  maps_url VARCHAR(500) NULL,
  business_hours VARCHAR(255) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  CONSTRAINT chk_business_settings_single_row CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 20. promotional_banners
CREATE TABLE promotional_banners (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(200) NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  provider_public_id VARCHAR(255) NULL,
  link_url VARCHAR(500) NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_promotional_banners_active_order (active, display_order),
  CONSTRAINT chk_promotional_banners_active CHECK (active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 21. testimonials
CREATE TABLE testimonials (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  author_name VARCHAR(150) NOT NULL,
  content TEXT NOT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_testimonials_active_order (active, display_order),
  CONSTRAINT chk_testimonials_active CHECK (active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 22. faqs
CREATE TABLE faqs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  question VARCHAR(500) NOT NULL,
  answer TEXT NOT NULL,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_faqs_active_order (active, display_order),
  CONSTRAINT chk_faqs_active CHECK (active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 23. seo_metadata (page-level only; no entity foreign keys in this stage)
CREATE TABLE seo_metadata (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  page_key VARCHAR(100) NOT NULL,
  meta_title VARCHAR(255) NULL,
  meta_description VARCHAR(500) NULL,
  og_image_url VARCHAR(500) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_seo_metadata_page_key (page_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 24. audit_logs (append-only through the application)
CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_admin_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  before_redacted JSON NULL,
  after_redacted JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  KEY idx_audit_logs_actor_admin_id (actor_admin_id),
  KEY idx_audit_logs_action (action),
  KEY idx_audit_logs_entity (entity_type, entity_id),
  KEY idx_audit_logs_created_at (created_at),
  CONSTRAINT fk_audit_logs_actor_admin_id FOREIGN KEY (actor_admin_id)
    REFERENCES admins (id) ON DELETE SET NULL ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
