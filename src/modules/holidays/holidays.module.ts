import { Module } from "@nestjs/common";
import { CompanyCalendarModule } from "../../common/company-calendar";
import { HolidaysController } from "./controllers/holidays.controller";
import { HolidaysRepository } from "./repositories/holidays.repository";
import { PrismaHolidaysRepository } from "./repositories/prisma-holidays.repository";
import { HolidaysService } from "./services/holidays.service";

@Module({
  imports: [CompanyCalendarModule],
  controllers: [HolidaysController],
  providers: [HolidaysService, { provide: HolidaysRepository, useClass: PrismaHolidaysRepository }],
  exports: [HolidaysService],
})
export class HolidaysModule {}