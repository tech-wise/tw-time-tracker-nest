// Purpose: Normalize repeated or comma-separated query values into string arrays for multi-select filters.
// Boundary: Pure. Does not validate UUIDs or enums — DTOs do that after transform.
export function toStringList(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  const parts = Array.isArray(value) ? value : String(value).split(",");
  const list = parts
    .flatMap((part) => String(part).split(","))
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return list.length > 0 ? [...new Set(list)] : undefined;
}
