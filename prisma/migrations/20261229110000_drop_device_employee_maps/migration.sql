-- ZKTeco punches match on employees.employee_number, so the per-machine user map is no longer read.
-- No CASCADE: the drop fails if anything unexpected still depends on the table.
DROP TABLE "device_employee_maps";
