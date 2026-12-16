// Purpose: Hold role product rules that change with security policy, not with the deployment environment.
// Boundary: Change here and deploy. The CEO role must always keep role and permission view/manage grants.
export const ROLES_RULES = {
  ceoRoleSlug: "CEO",
  // These cannot be removed from the CEO role via PUT /roles/{id}/permissions.
  ceoLockedPermissionSlugs: ["roles.read", "roles.manage", "permissions.read", "permissions.assign"] as const,
} satisfies {
  ceoRoleSlug: string;
  ceoLockedPermissionSlugs: readonly string[];
};
