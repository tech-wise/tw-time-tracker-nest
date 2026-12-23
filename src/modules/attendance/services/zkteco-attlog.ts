// Purpose: Parse ZKTeco ATTLOG text into user numbers and punch instants.
// Boundary: Does not look up employees or write attendance. Times are the machine wall clock in the company time zone.
import { instantInZone, isRealDate } from "../../../common/calendar";
import { ZktecoAttlogLine } from "../types";

const LINE = /^(\S+)[\t ]+(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/;

// Turns one machine-local date and HH:MM:SS into the matching UTC instant.
export function instantAtLocalDateTime(date: string, time: string, timeZone: string): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(time);
  if (!match || !isRealDate(date)) {
    return null;
  }
  const minute = instantInZone(date, `${match[1]}:${match[2]}`, timeZone);
  return new Date(minute.getTime() + Number(match[3]) * 1000);
}

// Reads ATTLOG lines. Blank lines and lines that are not a user number plus a timestamp are skipped.
export function parseAttlog(body: string, timeZone: string): ZktecoAttlogLine[] {
  const lines: ZktecoAttlogLine[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const match = LINE.exec(trimmed);
    if (!match) {
      continue;
    }
    const punchedAt = instantAtLocalDateTime(match[2], match[3], timeZone);
    if (!punchedAt) {
      continue;
    }
    lines.push({ deviceUserId: match[1], punchedAt, raw: trimmed });
  }
  return lines;
}

// True when two instants fall in the same second. Machine retries repeat the stored punch time.
export function sameSecond(left: string | Date | null, right: Date): boolean {
  if (!left) {
    return false;
  }
  const leftMs = left instanceof Date ? left.getTime() : Date.parse(left);
  if (!Number.isFinite(leftMs)) {
    return false;
  }
  return Math.floor(leftMs / 1000) === Math.floor(right.getTime() / 1000);
}
