import { createHash, timingSafeEqual } from "crypto";

import { createLogger } from "@homarr/core/infrastructure/logs";
import type { Database } from "@homarr/db";
import { eq } from "@homarr/db";
import { apiKeys, users } from "@homarr/db/schema";
import type { GroupPermissionKey } from "@homarr/definitions";
import { getPermissionsWithChildren, groupPermissionKeys } from "@homarr/definitions";

import { parseScopes } from "./scopes";

const logger = createLogger({ module: "serviceKeys" });

const variablePattern = /^SERVICE_KEY_([A-Z0-9_]+)$/;
const principalPrefix = "service:";
const minimumKeyLength = 32;
// The principal is stored as a user id, which is at most 64 characters long.
const maximumPrincipalLength = 64;

interface ServiceKey {
  variable: string;
  principalId: string;
  digest: Buffer;
}

const hash = (value: string) => createHash("sha256").update(value).digest();

const readServiceKeys = () => {
  const accepted: ServiceKey[] = [];
  const refused: { variable: string; reason: string }[] = [];

  for (const [variable, rawValue] of Object.entries(process.env)) {
    const name = variablePattern.exec(variable)?.[1];
    if (!name) continue;

    // A header never carries surrounding white space, so a value with it could not be used.
    const value = rawValue?.trim() ?? "";
    // A stack passes the variable on also when nothing was set for it.
    if (value === "") continue;

    const principalId = `${principalPrefix}${name.toLowerCase()}`;

    if (value.length < minimumKeyLength) {
      refused.push({ variable, reason: `the key is shorter than ${minimumKeyLength} characters` });
      continue;
    }
    if (principalId.length > maximumPrincipalLength) {
      refused.push({ variable, reason: "the name is too long" });
      continue;
    }

    accepted.push({ variable, principalId, digest: hash(value) });
  }

  return { accepted, refused };
};

/** Says at boot which service keys are in use and which were refused, never their values. */
export const logServiceKeys = () => {
  const { accepted, refused } = readServiceKeys();
  for (const { variable, reason } of refused) {
    logger.error(`Refused the service key ${variable}: ${reason}`);
  }
  for (const { principalId } of accepted) {
    logger.info(`Accepting the service key of ${principalId}`);
  }
};

export const isServicePrincipalId = (userId: string) => userId.startsWith(principalPrefix);

/** The principals whose variable is set right now. Removing the variable ends what they may do. */
export const getServicePrincipalIds = () => readServiceKeys().accepted.map(({ principalId }) => principalId);

/** Returns the principal a raw key belongs to, or null. */
export const findServicePrincipalId = (rawKey: string): string | null => {
  const digest = hash(rawKey);
  let principalId: string | null = null;
  // No early exit: the time taken must not tell which key came close.
  for (const serviceKey of readServiceKeys().accepted) {
    if (timingSafeEqual(serviceKey.digest, digest)) principalId = serviceKey.principalId;
  }
  return principalId;
};

/**
 * Boards, permissions and keys refer to a row in the user table, so a service
 * needs one as well. It has no password and its provider matches no way to sign
 * in, so nobody can sign in as it.
 */
export const ensureServiceUserAsync = async (db: Database, principalId: string) => {
  const findAsync = async () =>
    await db.query.users.findFirst({
      where: eq(users.id, principalId),
      columns: { id: true, name: true, email: true, emailVerified: true },
    });

  const existing = await findAsync();
  if (existing) return existing;

  try {
    await db.insert(users).values({ id: principalId, name: principalId, provider: "service" });
  } catch (error) {
    // Two first requests at the same time: the other one created it.
    const created = await findAsync();
    if (created) return created;
    throw error;
  }
  return { id: principalId, name: principalId, email: null, emailVerified: null };
};

const getServiceScopesRowAsync = async (db: Database, principalId: string) =>
  await db.query.apiKeys.findFirst({ where: eq(apiKeys.id, principalId), columns: { scopes: true } });

/**
 * What was chosen for a service in the web page or over the API, or null when
 * nothing was. The choice is a row in the key table under the id of the
 * principal, with no hash, so it never signs anyone in.
 */
export const getServiceScopesAsync = async (
  db: Database,
  principalId: string,
): Promise<GroupPermissionKey[] | null> => {
  const row = await getServiceScopesRowAsync(db, principalId);
  if (!row) return null;
  const scopes = parseScopes(row.scopes);
  // Guessing "everything" would hand back what someone took away.
  if (scopes === null) throw new Error(`The stored scopes of ${principalId} cannot be read`);
  return scopes;
};

/** Everything, or what was chosen. Nothing once the variable is gone. */
export const getServicePermissionsAsync = async (db: Database, principalId: string): Promise<GroupPermissionKey[]> => {
  if (!getServicePrincipalIds().includes(principalId)) return [];
  const scopes = await getServiceScopesAsync(db, principalId);
  return scopes === null ? [...groupPermissionKeys] : getPermissionsWithChildren(scopes);
};

export const setServiceScopesAsync = async (db: Database, principalId: string, scopes: GroupPermissionKey[]) => {
  await ensureServiceUserAsync(db, principalId);
  const value = JSON.stringify(scopes);
  const updateAsync = async () => await db.update(apiKeys).set({ scopes: value }).where(eq(apiKeys.id, principalId));

  if ((await getServiceScopesRowAsync(db, principalId)) !== undefined) {
    await updateAsync();
    return;
  }
  try {
    await db
      .insert(apiKeys)
      .values({ id: principalId, apiKey: "", userId: principalId, name: principalId, scopes: value });
  } catch (error) {
    // Two first changes at the same time: the other one created it.
    if ((await getServiceScopesRowAsync(db, principalId)) === undefined) throw error;
    await updateAsync();
  }
};
