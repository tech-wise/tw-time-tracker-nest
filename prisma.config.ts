// Purpose: Point Prisma at the schema, migrations, and seed command.
// Boundary: The database URL is read here. prisma/schema.prisma does not contain it.
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
