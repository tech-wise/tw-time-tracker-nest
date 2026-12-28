// Purpose: Hold role product rules that change with security policy, not with the deployment environment.
// Boundary: Change here and deploy. The CEO role must always keep role, permission, and salary grants, and only it may hold salary grants.
// CEO runs payroll and is excluded from employee rosters and payslips (salary is outside this payroll).
// CEO employee records are view-only for attendance/salary/status; only a CEO login may edit that profile.
export const ROLES_RULES = {
  ceoRoleSlug: "CEO",
  // These cannot be removed from the CEO role via PUT /roles/{id}/permissions.
  ceoLockedPermissionSlugs: ["roles.read", "roles.manage", "permissions.read", "permissions.assign", "salary.read", "salary.manage"] as const,
  // These cannot be granted to any role other than CEO.
  ceoOnlyPermissionSlugs: ["salary.read", "salary.manage"] as const,
} satisfies {
  ceoRoleSlug: string;
  ceoLockedPermissionSlugs: readonly string[];
  ceoOnlyPermissionSlugs: readonly string[];
};

export const CEO_WORKFORCE_MESSAGES = {
  noAttendance: "The CEO does not mark attendance",
  noSalary: "The CEO salary is managed outside payroll",
  noStatus: "The CEO employment status cannot be changed here",
  noExceptions: "The CEO does not use attendance exceptions",
  profileViewOnly: "Only a CEO user can edit the CEO employee profile",
} as const;
