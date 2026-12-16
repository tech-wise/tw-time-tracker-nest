-- Drop the EMPLOYEE login role for now. Every user remains an employee; not every employee has a login.
WITH employee_role_users AS (
  SELECT u."id"
  FROM "users" u
  INNER JOIN "roles" r ON r."id" = u."role_id"
  WHERE r."slug" = 'EMPLOYEE'
)
DELETE FROM "attendance_comments"
WHERE "author_id" IN (SELECT "id" FROM employee_role_users);

UPDATE "employees"
SET "user_id" = NULL
WHERE "user_id" IN (
  SELECT u."id" FROM "users" u
  INNER JOIN "roles" r ON r."id" = u."role_id"
  WHERE r."slug" = 'EMPLOYEE'
);

DELETE FROM "users"
WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "slug" = 'EMPLOYEE');

DELETE FROM "role_permissions"
WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "slug" = 'EMPLOYEE');

DELETE FROM "roles" WHERE "slug" = 'EMPLOYEE';
