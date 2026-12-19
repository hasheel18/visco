-- Record whether a persistent admin session has completed mandatory TOTP.
-- Pending password-only challenges leave this column NULL.
ALTER TABLE admin_sessions
  ADD COLUMN totp_verified_at DATETIME(6) NULL AFTER last_activity_at;
