// Purpose: Provide one Prisma client to every module.
// Boundary: No queries. Callers use PrismaService.
import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
