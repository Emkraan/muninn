import type { GroupPermissionKey } from "@homarr/definitions";

/**
 * The stored scopes of a key, or null when there are none to read. For a key a
 * person made, null is a key from before scopes existed and means everything,
 * so that a malformed value does not silently lock the key out.
 */
export const parseScopes = (raw: string | null): GroupPermissionKey[] | null => {
  if (raw === null || raw.length === 0) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return null;
    }
    return parsed.filter((value): value is GroupPermissionKey => typeof value === "string");
  } catch {
    return null;
  }
};
