// Purpose: Load employee runtime settings: avatar upload directory from the environment.
// Boundary: Allowed mime types and size caps stay in employees.rules. Missing dir is created on first save.
import { registerAs } from "@nestjs/config";
import { join } from "node:path";

export const employeesConfig = registerAs("employees", () => ({
  avatarUploadDir: process.env.AVATAR_UPLOAD_DIR?.trim() || join(process.cwd(), "uploads", "avatars"),
}));
