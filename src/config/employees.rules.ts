// Purpose: Hold employee product rules for login roles created with an employee, and avatar upload limits.
// Boundary: Change here and deploy. CEO is never assigned from employee create — only ADMINISTRATOR (isAdmin) or EMPLOYEE.
// Avatars are stored on disk (not on the employees table). Allowed types and size live here; the upload directory is env.
export const EMPLOYEES_RULES = {
  // Login role when isAdmin is false.
  employeeRoleSlug: "EMPLOYEE",
  // Login role when isAdmin is true. CEO is seed-only and cannot be chosen here.
  administratorRoleSlug: "ADMINISTRATOR",
  // Optional avatar on create/update: max bytes and MIME types.
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
} satisfies {
  employeeRoleSlug: string;
  administratorRoleSlug: string;
  avatarMaxBytes: number;
  avatarMimeTypes: readonly string[];
};
