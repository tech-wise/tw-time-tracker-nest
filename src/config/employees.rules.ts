// Purpose: Hold employee product rules for login roles created with an employee.
// Boundary: Change here and deploy. CEO is never assigned from employee create — only ADMINISTRATOR (isAdmin) or EMPLOYEE.
export const EMPLOYEES_RULES = {
  // Login role when isAdmin is false.
  employeeRoleSlug: "EMPLOYEE",
  // Login role when isAdmin is true. CEO is seed-only and cannot be chosen here.
  administratorRoleSlug: "ADMINISTRATOR",
} satisfies {
  employeeRoleSlug: string;
  administratorRoleSlug: string;
};
