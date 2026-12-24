// @vitest-environment node
import { randomBytes } from "crypto";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { Session } from "@homarr/auth";
import { createId } from "@homarr/common";
import { apiKeys, users } from "@homarr/db/schema";
import { createDb } from "@homarr/db/test";
import type { GroupPermissionKey } from "@homarr/definitions";
import { groupPermissionKeys } from "@homarr/definitions";

import { apiKeysRouter } from "../apiKeys";

// The audit log signs its entries with a key derived from this one.
vi.mock("@homarr/common/env", () => ({ env: { SECRET_ENCRYPTION_KEY: "0".repeat(64) } }));
vi.mock("@homarr/auth", async () => {
  const security = await import("@homarr/auth/security");
  return { ...security, auth: () => null };
});

const setupAsync = async (permissions: GroupPermissionKey[], isApiKey?: true) => {
  const db = createDb();
  const userId = createId();
  await db.insert(users).values({ id: userId, name: "someone" });
  const session: Session = {
    user: { id: userId, permissions, colorScheme: "light" },
    expires: new Date().toISOString(),
    isApiKey,
  };
  return { db, caller: apiKeysRouter.createCaller({ db, deviceType: undefined, session }) };
};

describe("API keys", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("create returns the token once and stores only its hash", async () => {
    const { db, caller } = await setupAsync(["other-view-logs", "other-manage-api-keys"]);

    const created = await caller.create({ name: "logs", scopes: ["other-view-logs"], expiresInDays: 7 });

    const secret = created.token.split(".")[1] ?? "";
    expect(created.token).toBe(`${created.id}.${secret}`);
    expect(secret.length).toBeGreaterThan(20);
    const [stored] = await db.query.apiKeys.findMany();
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(stored?.scopes).toBe('["other-view-logs"]');
    const daysLeft = ((stored?.expiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(daysLeft).toBeGreaterThan(6.9);
    expect(daysLeft).toBeLessThan(7.1);

    const listed = await caller.getAll();
    expect(listed).toMatchObject([{ id: created.id, managed: "user" }]);
    expect(JSON.stringify(listed)).not.toContain(secret);
  });

  test("scopes beyond the caller's own are refused", async () => {
    const { db, caller } = await setupAsync(["other-view-logs"]);

    await expect(caller.create({ name: "too much", scopes: ["admin"] })).rejects.toThrow("permissions you do not have");
    expect(await db.query.apiKeys.findMany()).toEqual([]);
  });

  test("an empty list of scopes means the read-only set and never everything", async () => {
    const { db, caller } = await setupAsync([
      "board-view-all",
      "app-use-all",
      "integration-use-all",
      "media-view-all",
      "other-view-logs",
    ]);

    await caller.create({ name: "empty", scopes: [] });

    const [stored] = await db.query.apiKeys.findMany();
    expect(JSON.parse(stored?.scopes ?? "")).toEqual([
      "board-view-all",
      "app-use-all",
      "integration-use-all",
      "media-view-all",
    ]);
  });

  test("a key makes or widens keys only when it holds the key-management permission", async () => {
    const without = await setupAsync(["other-view-logs"], true);
    await expect(without.caller.create({ name: "next", scopes: ["other-view-logs"] })).rejects.toThrow(
      "may not manage",
    );
    await expect(without.caller.update({ id: "any", scopes: ["other-view-logs"] })).rejects.toThrow("may not manage");

    const holding = await setupAsync(["other-view-logs", "other-manage-api-keys"], true);
    await expect(holding.caller.create({ name: "next", scopes: ["other-view-logs"] })).resolves.toHaveProperty("token");
  });

  test("with the key-management permission anyone's key is changed, without it only one's own", async () => {
    const { db, caller } = await setupAsync(["other-view-logs", "media-upload", "other-manage-api-keys"]);
    await db.insert(users).values({ id: "other", name: "other" });
    await db.insert(apiKeys).values({ id: "theirs", apiKey: "hash", userId: "other", name: "theirs", scopes: "[]" });

    await caller.update({ id: "theirs", scopes: ["media-upload"] });
    expect((await db.query.apiKeys.findFirst())?.scopes).toBe('["media-upload"]');
    await expect(caller.update({ id: "theirs", scopes: ["admin"] })).rejects.toThrow("permissions you do not have");

    const session: Session = {
      user: { id: "someone-else", permissions: ["media-upload"], colorScheme: "light" },
      expires: new Date().toISOString(),
    };
    const without = apiKeysRouter.createCaller({ db, deviceType: undefined, session });
    await expect(without.update({ id: "theirs", scopes: ["media-upload"] })).rejects.toThrow("not found");
  });

  test("only a holder of every permission chooses what a service key may do", async () => {
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", randomBytes(24).toString("hex"));
    const id = "service:claudius";
    const partly = await setupAsync(["other-manage-api-keys", "other-view-logs"]);
    await expect(partly.caller.update({ id, scopes: ["other-view-logs"] })).rejects.toThrow("every permission");

    const { db, caller } = await setupAsync([...groupPermissionKeys]);
    await expect(caller.update({ id: "service:gone", scopes: ["other-view-logs"] })).rejects.toThrow("not found");
    await expect(caller.update({ id, scopes: [] })).rejects.toThrow();
    await caller.update({ id, scopes: ["other-view-logs"] });
    await caller.update({ id, scopes: ["media-upload"] });

    const listed = await caller.getAll();
    expect(listed).toMatchObject([{ id, managed: "deployment", scopes: '["media-upload"]' }]);
    const [, change] = await db.query.adminAudit.findMany();
    expect(change).toMatchObject({ action: "apiKeys.update", targetId: id });
    expect(JSON.parse(change?.detail ?? "")).toEqual({ before: '["other-view-logs"]', after: ["media-upload"] });
  });

  test("service keys are listed as managed by the deployment and cannot be deleted", async () => {
    const key = randomBytes(24).toString("hex");
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);
    const { db, caller } = await setupAsync(["other-manage-api-keys"]);

    const listed = await caller.getAll();
    expect(listed).toMatchObject([{ id: "service:claudius", managed: "deployment", createdAt: null }]);
    expect(JSON.stringify(listed)).not.toContain(key);
    await expect(caller.delete({ apiKeyId: "service:claudius" })).rejects.toThrow("environment variable");
    expect(await db.select().from(apiKeys)).toEqual([]);
  });
});
