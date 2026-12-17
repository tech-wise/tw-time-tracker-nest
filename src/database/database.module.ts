// Purpose: Provide one Prisma client to every module.
// Boundary: No queries. Callers use PrismaService. RetentionService is for ops/scripts, not request paths.
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";
import { RetentionService } from "./retention.service";

@Global()
@Module({
  providers: [PrismaService, RetentionService],
  exports: [PrismaService, RetentionService],
})
export class DatabaseModule {}
