// Purpose: Cover pay arithmetic for v2 attendance statuses: first leave free, further leaves, sandwich weekend leave, half days, unmarked, bonus gates, Extra Days, joining/leaving, rounding.
// Boundary: Pure function. November 2026 has 21 Monday-to-Friday days (2 to 30 November). No database and no HTTP.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AttendanceStatus } from "../../attendance/types";
import { formatMoney } from "./money";
import { calculatePay } from "./payroll-calculator";
import { input, marksFor, WEEKDAYS } from "./payroll-calculator-test-support";

describe("calculatePay", () => {
  it("pays the full month plus one bonus day when the month ended with perfect attendance", () => {
    assert.deepEqual(calculatePay(input({})), {
      workingDays: 21,
      payableDays: 22,
      unpaidDays: -1,
      extraDays: 0,
      netCents: 2_200_000,
    });
  });

  it("skips the bonus while the month is still open", () => {
    assert.deepEqual(calculatePay(input({ today: "2026-11-15" })), {
      workingDays: 21,
      payableDays: 21,
      unpaidDays: 0,
      extraDays: 0,
      netCents: 2_100_000,
    });
  });

  it("counts full WFH and half-on-site/half-WFH as full days and still awards the bonus after month end", () => {
    const marks = marksFor(WEEKDAYS, "FULL_WFH");
    marks.set(WEEKDAYS[0]!, "HALF_ONSITE_HALF_WFH");
    assert.equal(calculatePay(input({ marks })).payableDays, 22);
    assert.equal(calculatePay(input({ marks })).netCents, 2_200_000);
  });

  it("deducts unmarked working days on or before today and skips the bonus after month end", () => {
    const marks = marksFor(WEEKDAYS.slice(1), "FULL_ONSITE");
    assert.deepEqual(calculatePay(input({ marks, today: "2026-11-15" })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 0,
      netCents: 2_000_000,
    });
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 0,
      netCents: 2_000_000,
    });
  });

  it("does not deduct unmarked working days that are still in the future", () => {
    const throughToday = WEEKDAYS.filter((day) => day <= "2026-11-15");
    assert.equal(throughToday.length, 10);
    const marks = marksFor(throughToday, "FULL_ONSITE");
    // Future unmarked weekdays stay payable in a mid-month draft; they deduct only once today passes them.
    assert.deepEqual(calculatePay(input({ marks, today: "2026-11-15" })), {
      workingDays: 21,
      payableDays: 21,
      unpaidDays: 0,
      extraDays: 0,
      netCents: 2_100_000,
    });
  });

  it("deducts half for one HALF_ONSITE and still awards half the perfect-attendance bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "HALF_ONSITE");
    // 21 employed − 0.5 half + 0.5 bonus = 21
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 21,
      unpaidDays: 0,
      extraDays: 0,
      netCents: 2_100_000,
    });
  });

  it("deducts for two half days and skips the bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "HALF_ONSITE");
    marks.set(WEEKDAYS[1]!, "HALF_WFH");
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 0,
      netCents: 2_000_000,
    });
  });

  it("does not deduct the first LEAVE in the month but skips the bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "LEAVE");
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 21,
      unpaidDays: 0,
      extraDays: 0,
      netCents: 2_100_000,
    });
  });

  it("deducts a full day for each LEAVE after the first and skips the bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "LEAVE");
    marks.set(WEEKDAYS[1]!, "LEAVE");
    marks.set(WEEKDAYS[2]!, "LEAVE");
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 19,
      unpaidDays: 2,
      extraDays: 0,
      netCents: 1_900_000,
    });
  });

  it("leaves out the days before the joining date and skips the bonus for a mid-month joiner", () => {
    const result = calculatePay(input({ employment: [{ from: "2026-11-16", until: null }] }));
    assert.deepEqual(result, {
      workingDays: 21,
      payableDays: 11,
      unpaidDays: 10,
      extraDays: 0,
      netCents: 1_100_000,
    });
  });

  it("leaves out the leaving day and every day after it and skips the bonus", () => {
    const result = calculatePay(input({ employment: [{ from: "2025-01-01", until: "2026-11-10" }] }));
    assert.equal(result.payableDays, 6);
    assert.equal(result.extraDays, 0);
    assert.equal(result.netCents, 600_000);
  });

  it("leaves out the gap before a rehire and skips the bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    for (const day of WEEKDAYS.filter((date) => date >= "2026-11-09" && date < "2026-11-16")) {
      marks.delete(day);
    }
    const result = calculatePay(
      input({
        marks,
        employment: [
          { from: "2025-01-01", until: "2026-11-09" },
          { from: "2026-11-16", until: null },
        ],
      }),
    );
    // 5 weekdays before leaving and 11 after returning. The unmarked gap is neither paid nor deducted.
    assert.equal(result.payableDays, 16);
    assert.equal(result.unpaidDays, 5);
  });

  it("ignores LEAVE marks on a weekend for deductions and Extra Days", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-07", "LEAVE");
    marks.set("2026-11-08", "LEAVE");
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 22,
      unpaidDays: -1,
      extraDays: 0,
      netCents: 2_200_000,
    });
  });

  it("counts Saturday and Sunday as leave when Friday and Monday are both LEAVE", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-09", "LEAVE");
    // Friday is the first leave (free); Saturday, Sunday, and Monday deduct. Bonus skipped.
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 18,
      unpaidDays: 3,
      extraDays: 0,
      netCents: 1_800_000,
    });
  });

  it("does not sandwich the weekend when only Friday or only Monday is LEAVE", () => {
    const fridayOnly = marksFor(WEEKDAYS, "FULL_ONSITE");
    fridayOnly.set("2026-11-06", "LEAVE");
    assert.equal(calculatePay(input({ marks: fridayOnly })).payableDays, 21);

    const mondayOnly = marksFor(WEEKDAYS, "FULL_ONSITE");
    mondayOnly.set("2026-11-09", "LEAVE");
    assert.equal(calculatePay(input({ marks: mondayOnly })).payableDays, 21);
  });

  it("does not sandwich the weekend when Friday or Monday is a half day", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-09", "HALF_ONSITE");
    // First leave free, Monday half deducts 0.5, weekend stays unpaid-off.
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 20.5,
      unpaidDays: 0.5,
      extraDays: 0,
      netCents: 2_050_000,
    });
  });

  it("sandwiches a weekend that sits on the month boundary when Friday and Monday are LEAVE", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-10-30", "LEAVE");
    marks.set("2026-11-02", "LEAVE");
    // 1 Nov Sunday is sandwich leave and the month's first leave (free); 2 Nov Monday deducts.
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 0,
      netCents: 2_000_000,
    });
  });

  it("does not sandwich a weekend day the employee actually worked", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-07", "FULL_ONSITE");
    marks.set("2026-11-09", "LEAVE");
    // Friday free, Sunday sandwich deducts, Monday deducts, Saturday Extra Day pays.
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 1,
      netCents: 2_000_000,
    });
  });

  it("does not sandwich the weekend when Friday is before the joining date", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-09", "LEAVE");
    marks.set("2026-11-10", "LEAVE");
    // Monday is the first leave (free) and Tuesday deducts. 16 employed weekdays.
    const result = calculatePay(input({ marks, employment: [{ from: "2026-11-07", until: null }] }));
    assert.equal(result.payableDays, 15);
  });

  it("does not sandwich the weekend when Monday is on or after the leaving day", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-09", "LEAVE");
    // Friday is the only leave and is free. 5 employed weekdays.
    const result = calculatePay(input({ marks, employment: [{ from: "2025-01-01", until: "2026-11-09" }] }));
    assert.equal(result.payableDays, 5);
  });

  it("caps deductions at the employed working days so a short employment cannot go negative", () => {
    // August 2026 starts on a Saturday. Saturday is free, then Sunday and Monday would deduct 2 from 1 employed weekday.
    const marks = new Map<string, AttendanceStatus>([
      ["2026-07-31", "LEAVE"],
      ["2026-08-03", "LEAVE"],
    ]);
    const employment = [{ from: "2025-01-01", until: "2026-08-04" }];
    const result = calculatePay(input({ month: 8, marks, employment }));
    assert.equal(result.payableDays, 0);
    assert.equal(result.netCents, 0);
    assert.equal(formatMoney(result.netCents), "0.00");

    // Extra Day pay is added after the cap.
    marks.set("2026-08-04", "FULL_ONSITE");
    const withExtra = calculatePay(
      input({ month: 8, marks, employment: [{ from: "2025-01-01", until: "2026-08-05" }], holidays: new Set(["2026-08-04"]) }),
    );
    assert.equal(withExtra.payableDays, 1);
    assert.equal(withExtra.extraDays, 1);
  });

  it("leaveOnly: sandwich weekend days count as further leaves", () => {
    const marks = new Map<string, AttendanceStatus>();
    marks.set("2026-11-06", "LEAVE");
    marks.set("2026-11-09", "LEAVE");
    assert.deepEqual(calculatePay(input({ marks, mode: "leaveOnly" })), {
      workingDays: 21,
      payableDays: 18,
      unpaidDays: 3,
      extraDays: 0,
      netCents: 1_800_000,
    });
  });

  it("adds Extra Day pay for work marks on a weekend", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-07", "FULL_ONSITE");
    marks.set("2026-11-08", "HALF_WFH");
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 24,
      unpaidDays: -3,
      extraDays: 2,
      netCents: 2_400_000,
    });
  });

  it("stacks Extra Day pay with the perfect-attendance bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-07", "FULL_ONSITE");
    // 21 employed + 1 bonus + 1 extra = 23
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 23,
      unpaidDays: -2,
      extraDays: 1,
      netCents: 2_300_000,
    });
  });

  it("pays Extra Days even when leave blocks the perfect-attendance bonus", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "LEAVE");
    marks.set("2026-11-07", "FULL_WFH");
    marks.set("2026-11-08", "FULL_ONSITE");
    // first leave free → 21 payable base, no bonus, +2 extra = 23
    assert.deepEqual(calculatePay(input({ marks })), {
      workingDays: 21,
      payableDays: 23,
      unpaidDays: -2,
      extraDays: 2,
      netCents: 2_300_000,
    });
  });

  it("pays Extra Days mid-month without awarding the bonus yet", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set("2026-11-07", "FULL_ONSITE");
    assert.deepEqual(calculatePay(input({ marks, today: "2026-11-15" })), {
      workingDays: 21,
      payableDays: 22,
      unpaidDays: -1,
      extraDays: 1,
      netCents: 2_200_000,
    });
  });

  it("does not count LEAVE or missing marks on holidays as Extra Days", () => {
    const holidays = new Set(["2026-11-11"]);
    const marks = marksFor(
      WEEKDAYS.filter((day) => day !== "2026-11-11"),
      "FULL_ONSITE",
    );
    marks.set("2026-11-11", "LEAVE");
    assert.deepEqual(calculatePay(input({ marks, holidays })), {
      workingDays: 20,
      payableDays: 21,
      unpaidDays: -1,
      extraDays: 0,
      netCents: 2_205_000,
    });
  });

  it("excludes company holidays from base working days and pays Extra Day for holiday work", () => {
    const holidays = new Set(["2026-11-11"]);
    const marks = marksFor(
      WEEKDAYS.filter((day) => day !== "2026-11-11"),
      "FULL_ONSITE",
    );
    marks.set("2026-11-11", "FULL_ONSITE");
    assert.deepEqual(calculatePay(input({ marks, holidays })), {
      workingDays: 20,
      payableDays: 22,
      unpaidDays: -2,
      extraDays: 1,
      netCents: 2_310_000,
    });
  });

  it("holiday Extra Day stacks with bonus when expected days are fully marked", () => {
    const holidays = new Set(["2026-11-11"]);
    const marks = marksFor(
      WEEKDAYS.filter((day) => day !== "2026-11-11"),
      "FULL_ONSITE",
    );
    marks.set("2026-11-11", "HALF_ONSITE");
    // 20 expected + 1 bonus + 1 extra (half still counts as Extra Day) = 22
    assert.deepEqual(calculatePay(input({ marks, holidays })), {
      workingDays: 20,
      payableDays: 22,
      unpaidDays: -2,
      extraDays: 1,
      netCents: 2_310_000,
    });
  });

  it("rounds to the nearest cent, halves upward", () => {
    const marks = marksFor(WEEKDAYS, "FULL_ONSITE");
    marks.set(WEEKDAYS[0]!, "HALF_ONSITE");
    // Mid-month: 21 − 0.5 half, no bonus yet → 20.5 payable → 100000 * 20.5 / 21
    assert.equal(calculatePay(input({ baseCents: 100_000, marks, today: "2026-11-15" })).netCents, 97_619);
  });

  it("pays nothing when the employee was not employed in the month", () => {
    assert.equal(calculatePay(input({ employment: [{ from: "2026-12-01", until: null }] })).netCents, 0);
  });

  it("leaveOnly: unmarked weekdays still get full pay and the bonus when there is no leave", () => {
    const marks = new Map<string, AttendanceStatus>();
    assert.deepEqual(calculatePay(input({ marks, mode: "leaveOnly" })), {
      workingDays: 21,
      payableDays: 22,
      unpaidDays: -1,
      extraDays: 0,
      netCents: 2_200_000,
    });
  });

  it("leaveOnly: first leave is free and further leaves deduct; no bonus", () => {
    const marks = new Map<string, AttendanceStatus>();
    marks.set(WEEKDAYS[0]!, "LEAVE");
    marks.set(WEEKDAYS[1]!, "LEAVE");
    assert.deepEqual(calculatePay(input({ marks, mode: "leaveOnly" })), {
      workingDays: 21,
      payableDays: 20,
      unpaidDays: 1,
      extraDays: 0,
      netCents: 2_000_000,
    });
  });
});
