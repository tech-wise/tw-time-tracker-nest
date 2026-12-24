CREATE TABLE "employee_avatars" (
    "employee_id" UUID PRIMARY KEY REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "mime_type" VARCHAR(32) NOT NULL,
    "data" BYTEA NOT NULL
);
