// Purpose: Turn an employee's joining date and status history into the spans of days they were employed.
// Boundary: Pure. Payroll and attendance both read employment from here. Dates are YYYY-MM-DD strings.
import { EmployeeStatusChange, LEFT_STATUSES } from "./types";

// `from` is employed. `until` is the leaving day, the first day no longer employed, or null while the span is open.
export type EmploymentInterval = {
  from: string;
  until: string | null;
};

// History must be oldest first. Leaving ends a span; a later leaving status keeps that end; an active status after leaving starts a new span.
export function employmentIntervals(
  joiningDate: string,
  history: readonly Pick<EmployeeStatusChange, "status" | "effectiveDate">[],
): EmploymentInterval[] {
  const intervals: EmploymentInterval[] = [];
  let from: string | null = joiningDate;
  for (const change of history) {
    const left = (LEFT_STATUSES as readonly string[]).includes(change.status);
    if (left && from !== null) {
      if (change.effectiveDate > from) {
        intervals.push({ from, until: change.effectiveDate });
      }
      from = null;
    } else if (!left && from === null) {
      from = change.effectiveDate < joiningDate ? joiningDate : change.effectiveDate;
      const previous = intervals[intervals.length - 1];
      // Leaving and returning on the same day leaves no gap.
      if (previous && previous.until === from) {
        intervals.pop();
        from = previous.from;
      }
    }
  }
  if (from !== null) {
    intervals.push({ from, until: null });
  }
  return intervals;
}

export function isEmployedOn(intervals: readonly EmploymentInterval[], day: string): boolean {
  return intervals.some((interval) => day >= interval.from && (interval.until === null || day < interval.until));
}

// True when at least one day from `first` to `last` is employed.
export function isEmployedDuring(intervals: readonly EmploymentInterval[], first: string, last: string): boolean {
  return intervals.some((interval) => interval.from <= last && (interval.until === null || interval.until > first));
}

// True when one span covers every day from `first` to `last`.
export function isEmployedThroughout(intervals: readonly EmploymentInterval[], first: string, last: string): boolean {
  return intervals.some((interval) => interval.from <= first && (interval.until === null || interval.until > last));
}
