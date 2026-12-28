// Purpose: Answer "what is today" in the company time zone, for any module that compares a date with today.
// Boundary: Holds one zone name, read from attendanceConfig. It reads no database. Modules import CompanyCalendarModule and inject CompanyCalendar.
import { Module } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { attendanceConfig } from "../config/attendance.config";
import { todayIn } from "./calendar";

export abstract class CompanyCalendar {
  // Today's date as YYYY-MM-DD in the company time zone.
  abstract today(): string;

  // The company date, as YYYY-MM-DD, on which `instant` falls.
  abstract dateOf(instant: Date): string;
}

export class ConfiguredCompanyCalendar extends CompanyCalendar {
  constructor(private readonly timeZone: string) {
    super();
  }

  today(): string {
    return todayIn(this.timeZone);
  }

  dateOf(instant: Date): string {
    return todayIn(this.timeZone, instant);
  }
}

@Module({
  providers: [
    {
      provide: CompanyCalendar,
      inject: [attendanceConfig.KEY],
      useFactory: (config: ConfigType<typeof attendanceConfig>) => new ConfiguredCompanyCalendar(config.timeZone),
    },
  ],
  exports: [CompanyCalendar],
})
export class CompanyCalendarModule {}
