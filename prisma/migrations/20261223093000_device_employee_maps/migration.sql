-- CreateTable
CREATE TABLE "device_employee_maps" (
    "id" UUID NOT NULL,
    "device_serial" VARCHAR(64) NOT NULL,
    "device_user_id" VARCHAR(32) NOT NULL,
    "employee_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "device_employee_maps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_employee_maps_device_serial_device_user_id_key" ON "device_employee_maps"("device_serial", "device_user_id");

-- CreateIndex
CREATE INDEX "device_employee_maps_employee_id_idx" ON "device_employee_maps"("employee_id");

-- AddForeignKey
ALTER TABLE "device_employee_maps" ADD CONSTRAINT "device_employee_maps_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
