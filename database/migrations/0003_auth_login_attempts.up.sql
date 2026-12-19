-- Persistent, concurrency-safe login throttling state.
-- Identifiers are domain-separated HMAC hashes, never plaintext account or IP data.
CREATE TABLE auth_login_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subject_type VARCHAR(16) NOT NULL,
  subject_hash CHAR(64) NOT NULL,
  failed_count INT UNSIGNED NOT NULL DEFAULT 0,
  window_started_at DATETIME(6) NOT NULL,
  locked_until DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_auth_login_attempts_subject (subject_type, subject_hash),
  KEY idx_auth_login_attempts_locked_until (locked_until),
  CONSTRAINT chk_auth_login_attempts_subject_type
    CHECK (subject_type IN ('account', 'ip')),
  CONSTRAINT chk_auth_login_attempts_failed_count CHECK (failed_count >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
