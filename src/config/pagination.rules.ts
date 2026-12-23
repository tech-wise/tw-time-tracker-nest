// Purpose: Hold the shared list page size used by every paged table.
// Boundary: Change defaultPageSize here and deploy. The frontend table page size must match this default.
export const PAGINATION_RULES = {
  // Rows returned when a list request omits pageSize.
  defaultPageSize: 20,
  // Largest pageSize a list request may ask for.
  maxPageSize: 100,
} satisfies {
  defaultPageSize: number;
  maxPageSize: number;
};
