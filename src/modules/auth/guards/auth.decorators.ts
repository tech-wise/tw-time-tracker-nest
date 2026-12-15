// Purpose: Declare the route markers that the auth guards read.
// Boundary: Metadata only. The guards that act on it live in auth.guard.ts.
import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC = "auth:public";
export const PERMISSIONS = "auth:permissions";
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
export const RequirePermissions = (...permissions: string[]): MethodDecorator => SetMetadata(PERMISSIONS, permissions);
