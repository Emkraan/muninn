// @vitest-environment node
import { randomBytes } from "crypto";
import { afterEach, describe, expect, test, vi } from "vitest";

import { createId } from "@homarr/common";
import { eq } from "@homarr/db";
import { apiKeys, users } from "@homarr/db/schema";
import { createDb } from "@homarr/db/test";
import { groupPermissionKeys } from "@homarr/definitions";

import { hashPasswordAsync } from "../../security";
import { getSessionFromApiKeyAsync } from "../get-api-key-session";
import { getServicePrincipalIds, logServiceKeys, setServiceScopesAsync } from "../service-keys";

const { logged, log } = vi.hoisted(() => {
  const logged: string[] = [];
  const log = (...values: unknown[]) => void logged.push(JSON.stringify(values));
  return { logged, log };
});
vi.mock("@homarr/core/infrastructure/logs", () => ({
  createLogger: () => ({ info: log, warn: log, error: log }),
}));

const createKey = () => randomBytes(24).toString("hex");
const requestParams = ["127.0.0.1", "test-agent"] as const;

describe("service keys", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    logged.length = 0;
  });

  test("the raw key signs in as the service with every permission", async () => {
    const db = createDb();
    const key = createKey();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);

    const session = await getSessionFromApiKeyAsync(db, key, ...requestParams);

    expect(session?.user.id).toBe("service:claudius");
    // The audit log takes its actor from here.
    expect(session?.user.email).toBe("service:claudius");
    expect(session?.isApiKey).toBe(true);
    expect(session?.user.permissions.toSorted()).toEqual([...groupPermissionKeys].toSorted());
  });

  test("a second service is only another variable", async () => {
    const db = createDb();
    const [firstKey, secondKey] = [createKey(), createKey()];
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", firstKey);
    vi.stubEnv("SERVICE_KEY_NIGHTLY_REPORT", secondKey);

    expect((await getSessionFromApiKeyAsync(db, firstKey, ...requestParams))?.user.id).toBe("service:claudius");
    expect((await getSessionFromApiKeyAsync(db, secondKey, ...requestParams))?.user.id).toBe("service:nightly_report");
  });

  test("signing in twice keeps one row that nobody can sign in with", async () => {
    const db = createDb();
    const key = createKey();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);

    await Promise.all([1, 2].map(async () => await getSessionFromApiKeyAsync(db, key, ...requestParams)));

    const rows = await db.query.users.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "service:claudius", provider: "service", password: null, email: null });
    expect(JSON.stringify(rows)).not.toContain(key);
  });

  test("another key and a removed variable are refused", async () => {
    const db = createDb();
    const key = createKey();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);
    expect(await getSessionFromApiKeyAsync(db, createKey(), ...requestParams)).toBeNull();

    vi.stubEnv("SERVICE_KEY_CLAUDIUS", undefined);
    expect(await getSessionFromApiKeyAsync(db, key, ...requestParams)).toBeNull();
  });

  test("a key shorter than 32 characters is refused with a log line that does not show it", async () => {
    const db = createDb();
    const shortKey = createKey().slice(0, 31);
    const goodKey = createKey();
    vi.stubEnv("SERVICE_KEY_SHORT", shortKey);
    vi.stubEnv("SERVICE_KEY_GOOD", goodKey);

    logServiceKeys();

    expect(logged.join()).toContain("Refused the service key SERVICE_KEY_SHORT: the key is shorter than 32 characters");
    expect(await getSessionFromApiKeyAsync(db, shortKey, ...requestParams)).toBeNull();
    expect(getServicePrincipalIds()).toEqual(["service:good"]);
    expect(await getSessionFromApiKeyAsync(db, goodKey, ...requestParams)).not.toBeNull();
    expect(logged.join()).not.toContain(shortKey);
    expect(logged.join()).not.toContain(goodKey);
  });

  test("an empty variable means not configured and is not reported", async () => {
    const db = createDb();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", "");
    vi.stubEnv("SERVICE_KEY_BLANK", "  ");

    logServiceKeys();

    expect(logged).toEqual([]);
    expect(getServicePrincipalIds()).toEqual([]);
    expect(await getSessionFromApiKeyAsync(db, "", ...requestParams)).toBeNull();
  });

  test("a service holds what was chosen for it, and so do the keys it made", async () => {
    const db = createDb();
    const key = createKey();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);
    const permissionsAsync = async (rawKey: string) =>
      (await getSessionFromApiKeyAsync(db, rawKey, ...requestParams))?.user.permissions.toSorted();
    await permissionsAsync(key);
    const [id, token] = [createId(), createKey()];
    await db.insert(apiKeys).values({
      id,
      apiKey: await hashPasswordAsync(token),
      userId: "service:claudius",
      name: "made by the service",
      scopes: JSON.stringify(["other-view-logs", "media-upload"]),
    });

    await Promise.all([1, 2].map(async () => await setServiceScopesAsync(db, "service:claudius", ["media-full-all"])));

    expect(await permissionsAsync(key)).toEqual(["media-full-all", "media-upload", "media-view-all"]);
    expect(await permissionsAsync(`${id}.${token}`)).toEqual(["media-upload"]);
    // The stored choice is a row of the key table, but nobody can sign in with it.
    expect(await permissionsAsync("service:claudius.")).toBeUndefined();
    expect(await permissionsAsync("service:claudius.x")).toBeUndefined();

    await setServiceScopesAsync(db, "service:claudius", ["admin"]);
    expect(await permissionsAsync(key)).toEqual([...groupPermissionKeys].toSorted());

    await db.update(apiKeys).set({ scopes: "{" }).where(eq(apiKeys.id, "service:claudius"));
    await expect(permissionsAsync(key)).rejects.toThrow("cannot be read");
  });

  test("a key that a service made stops working with the service", async () => {
    const db = createDb();
    const key = createKey();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);
    await getSessionFromApiKeyAsync(db, key, ...requestParams);
    const [id, token] = [createId(), createKey()];
    await db.insert(apiKeys).values({
      id,
      apiKey: await hashPasswordAsync(token),
      userId: "service:claudius",
      name: "made by the service",
      scopes: JSON.stringify(["other-view-logs"]),
    });

    const whileSet = await getSessionFromApiKeyAsync(db, `${id}.${token}`, ...requestParams);
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", undefined);
    const afterRemoval = await getSessionFromApiKeyAsync(db, `${id}.${token}`, ...requestParams);

    expect(whileSet?.user.permissions).toEqual(["other-view-logs"]);
    expect(afterRemoval?.user.permissions).toEqual([]);
    expect(await db.query.users.findFirst({ where: eq(users.id, "service:claudius") })).toBeDefined();
  });
});
