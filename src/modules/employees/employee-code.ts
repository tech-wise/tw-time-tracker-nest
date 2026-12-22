// Purpose: Build the next business employee id from department code, joining date, and existing ids.
// Boundary: Pure string rules. Uniqueness against the database is checked by the caller after this returns.
// Pattern: {departmentCode}{YY}{MM}{NNN}, e.g. TE + 13 + 01 + 001 → TE1301001.
// NNN is the next number for that department code, padded to 3 digits. Existing ids that do not match the pattern are ignored for the sequence, then skipped if the candidate collides.

const EMPLOYEE_ID_MAX = 20;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function employeeCodePrefix(departmentCode: string, joiningDate: string): string {
  const year = joiningDate.slice(2, 4);
  const month = joiningDate.slice(5, 7);
  return `${departmentCode.toUpperCase()}${year}${month}`;
}

export function nextEmployeeCode(departmentCode: string, joiningDate: string, existingIds: readonly string[]): string {
  const code = departmentCode.toUpperCase();
  const prefix = employeeCodePrefix(code, joiningDate);
  const pattern = new RegExp(`^${escapeRegex(code)}\\d{4}(\\d{3,})$`);
  const taken = new Set(existingIds.map((id) => id.toUpperCase()));
  let max = 0;
  for (const id of taken) {
    const match = pattern.exec(id);
    if (!match) continue;
    const sequence = Number(match[1]);
    if (Number.isFinite(sequence)) max = Math.max(max, sequence);
  }

  let next = max + 1;
  for (;;) {
    const candidate = `${prefix}${String(next).padStart(3, "0")}`;
    if (candidate.length > EMPLOYEE_ID_MAX) {
      throw new Error("The generated employee id is longer than 20 characters");
    }
    if (!taken.has(candidate)) return candidate;
    next += 1;
  }
}
