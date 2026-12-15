// Purpose: Provide the current time to auth services.
// Boundary: Tests supply their own clock. This class is the production one.
import { Injectable } from "@nestjs/common";
import { Clock } from "./ports";

@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}
