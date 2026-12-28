// Purpose: Convert between decimal money strings ("50000.50") and whole cents, so no float touches an amount.
// Boundary: Pure functions. Holds no currency: the currency code travels beside the amount.
const MONEY_PATTERN = /^(\d{1,10})(?:\.(\d{1,2}))?$/;

// Whole cents for a string with at most 10 whole digits and 2 decimals, or null when the text is not such a string.
export function parseMoney(text: string): number | null {
  const match = MONEY_PATTERN.exec(text);
  if (!match) {
    return null;
  }
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

// "50000.50" for 5000050 cents.
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}
