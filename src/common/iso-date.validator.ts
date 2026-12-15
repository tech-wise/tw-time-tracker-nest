// Purpose: Validate that a request value is a real calendar date written as YYYY-MM-DD.
// Boundary: Shape check only. Whether the date is allowed for a route is decided in the service.
import { registerDecorator, ValidationOptions } from "class-validator";
import { isRealDate } from "./calendar";

export function IsIsoDate(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyName) => {
    registerDecorator({
      name: "isIsoDate",
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: `${String(propertyName)} must be a real date written as YYYY-MM-DD`, ...options },
      validator: { validate: (value: unknown) => typeof value === "string" && isRealDate(value) },
    });
  };
}
