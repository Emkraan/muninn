// @vitest-environment node
import { randomBytes } from "crypto";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { Session } from "@homarr/auth";
import { createId } from "@homarr/common";
import { apiKeys, users } from "@homarr/db/schema";
import { createDb } from "@homarr/db/test";
import type { GroupPermissionKey } from "@homarr/definitions";

import { apiKeysRouter } from "../apiKeys";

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
