// Purpose: Recognise the Prisma errors that repositories turn into domain errors.
// Boundary: Reads error codes only. Repositories decide which domain error to raise.
import { Prisma } from "@prisma/client";

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

// A unique index rejected the write.
export function isUniqueViolation(error: unknown): boolean {
  return hasCode(error, "P2002");
}

// An update or delete matched no row.
export function isRecordMissing(error: unknown): boolean {
  return hasCode(error, "P2025");
}

// A foreign key still points at the row, so the delete was refused.
export function isForeignKeyViolation(error: unknown): boolean {
  return hasCode(error, "P2003");
}
