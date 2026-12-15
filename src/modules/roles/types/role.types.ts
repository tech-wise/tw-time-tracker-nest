// Purpose: Declare the role and permission views and the commands that change them.
// Boundary: No Prisma models and no HTTP types. PermissionView comes from the auth module's public types.
import { PermissionView } from "../../auth/types";

export type RoleView = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PermissionRecord = PermissionView & { id: string };

export type RoleDetail = RoleView & { permissions: PermissionRecord[] };

export type CreateRoleCommand = {
  slug: string;
  name: string;
  description?: string | null;
};

export type UpdateRoleCommand = Partial<Pick<CreateRoleCommand, "name" | "description">>;
