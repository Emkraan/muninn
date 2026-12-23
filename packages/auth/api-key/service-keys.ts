import { createHash, timingSafeEqual } from "crypto";

import { createLogger } from "@homarr/core/infrastructure/logs";
import type { Database } from "@homarr/db";
import { eq } from "@homarr/db";
import { users } from "@homarr/db/schema";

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
