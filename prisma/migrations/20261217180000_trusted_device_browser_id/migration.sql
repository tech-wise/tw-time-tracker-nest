-- Stable browser id per trusted-device binding (userId + device_id). Supports multi-account trust on one browser.
ALTER TABLE "trusted_devices" ADD COLUMN "device_id" UUID;

-- Existing rows: use the row id as the browser device id (cookies must re-bind on next successful trust/login).
UPDATE "trusted_devices" SET "device_id" = "id" WHERE "device_id" IS NULL;

ALTER TABLE "trusted_devices" ALTER COLUMN "device_id" SET NOT NULL;

CREATE INDEX "trusted_devices_device_id_idx" ON "trusted_devices"("device_id");

-- One active binding per user per browser. Revoked rows are excluded so a later re-trust can reuse the pair.
CREATE UNIQUE INDEX "trusted_devices_user_id_device_id_active_key"
  ON "trusted_devices"("user_id", "device_id")
  WHERE "revoked_at" IS NULL;
