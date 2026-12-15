// Purpose: Turn a route parameter into a validated YYYY-MM-DD date.
// Boundary: Validates the shape only. A bad value becomes a 400 that names the parameter.
import { BadRequestException, PipeTransform } from "@nestjs/common";
import { isRealDate } from "../../../common/calendar";

export class ParseIsoDatePipe implements PipeTransform<string, string> {
  // Returns the value unchanged when it is a real date.
  transform(value: string): string {
    if (!isRealDate(value)) {
      throw new BadRequestException("date must be a real date written as YYYY-MM-DD");
    }
    return value;
  }
}
