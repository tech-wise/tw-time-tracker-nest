// Purpose: Encode per-user device secrets in the tw_device cookie so several accounts can trust one browser.
// Boundary: Cookie string ↔ map only. Does not touch the database. UA/OS are not used for identity.
const VAULT_VERSION = 1;
const MAX_ENTRIES = 8;

export type DeviceVault = Record<string, string>;

type VaultPayload = {
  v: number;
  t: DeviceVault;
};

// true when the value is a UUID (tw_device_id / user id keys).
export function isBrowserDeviceId(value: string | undefined | null): value is string {
  if (!value) {
    return false;
  }
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
}

// Multi-account vault from tw_device. Invalid or legacy bare tokens yield {}.
export function parseDeviceVault(raw: string | null | undefined): DeviceVault {
  if (!raw || raw.trim().length === 0) {
    return {};
  }
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as Partial<VaultPayload>;
    if (parsed.v !== VAULT_VERSION || typeof parsed.t !== "object" || parsed.t === null || Array.isArray(parsed.t)) {
      return {};
    }
    const vault: DeviceVault = {};
    for (const [userId, token] of Object.entries(parsed.t)) {
      if (typeof userId === "string" && userId.length > 0 && typeof token === "string" && token.length > 0) {
        vault[userId] = token;
      }
    }
    return vault;
  } catch {
    return {};
  }
}

// Pre-vault cookies stored a single opaque token. Detect when tw_device is not a vault payload.
export function legacyDeviceToken(raw: string | null | undefined): string | null {
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  if (Object.keys(parseDeviceVault(raw)).length > 0) {
    return null;
  }
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    JSON.parse(json);
    // Decoded as JSON but not a usable vault — ignore.
    return null;
  } catch {
    return raw.trim();
  }
}

export function serializeDeviceVault(vault: DeviceVault): string {
  const entries = Object.entries(vault).filter(([, token]) => token.length > 0);
  const trimmed = entries.length <= MAX_ENTRIES ? entries : entries.slice(entries.length - MAX_ENTRIES);
  const payload: VaultPayload = { v: VAULT_VERSION, t: Object.fromEntries(trimmed) };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function putDeviceToken(vault: DeviceVault, userId: string, token: string): DeviceVault {
  return { ...vault, [userId]: token };
}
