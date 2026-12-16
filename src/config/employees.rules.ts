// Purpose: Hold employee product rules for optional admin logins and avatar upload limits.
// Boundary: Change here and deploy. Login roles creatable from employee create: ADMINISTRATOR only (isAdmin).
// CEO is seed-only. The EMPLOYEE role is not used for now — employees may exist without a user account.
// Avatars are stored on disk (not on the employees table). Allowed types and size live here; the upload directory is env.
export const EMPLOYEES_RULES = {
  // Login role when isAdmin is true. CEO is seed-only and cannot be chosen here.
  administratorRoleSlug: "ADMINISTRATOR",
  // Optional avatar on create/update / account settings: max bytes and MIME types.
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
} satisfies {
  administratorRoleSlug: string;
  avatarMaxBytes: number;
  avatarMimeTypes: readonly string[];
};
