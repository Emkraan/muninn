// @vitest-environment node
import { randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { getOpenApiRouterAsync } from "@homarr/api/open-api";
import { medias, users } from "@homarr/db/schema";
import { createDb } from "@homarr/db/test";

import { GET as getAliasAsync, POST as postAliasAsync } from "../[...trpc]/route";
import { GET as exportAuditForPageAsync } from "../audit/export/route";
import { GET as getDocumentAsync } from "../openapi.json/route";
import {
  DELETE as deleteRestAsync,
  GET as getRestAsync,
  POST as postRestAsync,
  PUT as putRestAsync,
} from "../v1/[...trpc]/route";
import { GET as exportAuditAsync } from "../v1/audit/export/route";
import { POST as restoreBackupAsync } from "../v1/backup/import/route";

const database = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@homarr/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@homarr/db")>();
  // The routes keep the client they import, so it forwards to the database of the running test.
  const db = new Proxy({}, { get: (_, property) => Reflect.get(database.current as object, property) as unknown });
  return { ...original, db };
});
vi.mock("@homarr/auth", async () => {
  const security = await import("@homarr/auth/security");
  return { ...security, auth: () => null };
});
// The browser of these tests is signed in as an administrator.
vi.mock("@homarr/auth/next", async () => {
  const { groupPermissionKeys } = await import("@homarr/definitions");
  return { auth: () => ({ user: { id: "administrator", permissions: groupPermissionKeys } }) };
});

const key = randomBytes(24).toString("hex");

const createRequest = (
  path: string,
  { body, method = "GET", apiKey = key as string | null, ...headers } = {} as {
    method?: string;
    body?: unknown;
    apiKey?: string | null;
    "x-forwarded-prefix"?: string;
    cookie?: string;
  },
) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...headers,
      ...(apiKey === null ? {} : { ApiKey: apiKey }),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
  });

const readAsync = async (response: Response) => ({ status: response.status, body: (await response.json()) as unknown });

describe("key surface", () => {
  beforeAll(async () => {
    await getOpenApiRouterAsync();
  }, 120_000);
  beforeEach(() => {
    database.current = createDb();
    vi.stubEnv("SERVICE_KEY_CLAUDIUS", key);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("the document is served without sign-in and follows the gateway prefix", async () => {
    const { status, body } = await readAsync(
      await getDocumentAsync(createRequest("/api/openapi.json", { apiKey: null, "x-forwarded-prefix": "/muninn/" })),
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ openapi: expect.stringMatching(/^3\.1/) as string, servers: [{ url: "/muninn" }] });

    const forged = await getDocumentAsync(
      createRequest("/api/openapi.json", { "x-forwarded-prefix": "//evil.example" }),
    );
    expect((await readAsync(forged)).body).toMatchObject({ servers: [{ url: "/" }] });
  });

  test("a wrong key is refused everywhere, also for what anyone may see", async () => {
    const apiKey = randomBytes(24).toString("hex");
    expect((await getRestAsync(createRequest("/api/v1/groups", { apiKey }))).status).toBe(401);
    expect((await getRestAsync(createRequest("/api/v1/boards", { apiKey }))).status).toBe(401);
    expect((await exportAuditAsync(createRequest("/api/v1/audit/export", { apiKey }))).status).toBe(401);
    expect((await getAliasAsync(createRequest("/api/boards", { apiKey }))).status).toBe(401);
  });

  test("the session of a signed-in browser is refused under /api/v1 and writes nothing", async () => {
    const asBrowser = { apiKey: null, cookie: "homarr.session-token=signed-in" };
    const body = { name: "Operators" };

    expect((await getRestAsync(createRequest("/api/v1/boards", asBrowser))).status).toBe(401);
    expect((await postRestAsync(createRequest("/api/v1/groups", { ...asBrowser, method: "POST", body }))).status).toBe(
      401,
    );
    expect(
      (await deleteRestAsync(createRequest("/api/v1/groups/any", { ...asBrowser, method: "DELETE" }))).status,
    ).toBe(401);
    expect((await exportAuditAsync(createRequest("/api/v1/audit/export", asBrowser))).status).toBe(401);
    const restore = createRequest("/api/v1/backup/import", { ...asBrowser, method: "POST", body });
    expect((await restoreBackupAsync(restore)).status).toBe(401);
    expect(await (database.current as ReturnType<typeof createDb>).query.groups.findMany()).toEqual([]);

    // The page keeps its own address for the download.
    expect((await exportAuditForPageAsync(createRequest("/api/audit/export", asBrowser))).status).toBe(200);
  });

  test("the address before /api/v1 answers the same, for reads and writes", async () => {
    const post = { method: "POST", body: { name: "Operators" } };
    expect((await postAliasAsync(createRequest("/api/groups", post))).status).toBe(200);

    const answers = await Promise.all([
      getRestAsync(createRequest("/api/v1/groups/paginated?page=1&pageSize=5")).then(readAsync),
      getAliasAsync(createRequest("/api/groups/paginated?page=1&pageSize=5")).then(readAsync),
    ]);
    expect(answers[0]).toMatchObject({ status: 200, body: { items: [{ name: "Operators" }] } });
    expect(answers[1]).toEqual(answers[0]);
  });

  test("a scoped key does what its scopes say and nothing else", async () => {
    const created = await readAsync(
      await postRestAsync(
        createRequest("/api/v1/api-keys", { method: "POST", body: { name: "audit", scopes: ["other-audit-export"] } }),
      ),
    );
    expect(created.status).toBe(200);
    const { token } = created.body as { token: string };

    expect((await exportAuditAsync(createRequest("/api/v1/audit/export", { apiKey: token }))).status).toBe(200);
    expect((await getRestAsync(createRequest("/api/v1/audit", { apiKey: token }))).status).toBe(200);
    expect((await getRestAsync(createRequest("/api/v1/api-keys", { apiKey: token }))).status).toBe(403);
    const second = createRequest("/api/v1/api-keys", {
      method: "POST",
      apiKey: token,
      body: { name: "another", scopes: ["other-audit-export"] },
    });
    expect((await postRestAsync(second)).status).toBe(403);
  });

  test("a group is made, filled and handed over", async () => {
    const created = await readAsync(
      await postRestAsync(createRequest("/api/v1/groups", { method: "POST", body: { name: "Operators" } })),
    );
    expect(created.status).toBe(200);
    const groupId = created.body as string;

    const permissions = createRequest(`/api/v1/groups/${groupId}/permissions`, {
      method: "PUT",
      body: { permissions: ["other-view-logs"] },
    });
    expect((await putRestAsync(permissions)).status).toBe(200);
    expect(await readAsync(await getRestAsync(createRequest(`/api/v1/groups/${groupId}`)))).toMatchObject({
      status: 200,
      body: { name: "Operators", permissions: ["other-view-logs"] },
    });
  });

  test("the fixed path wins over the one with a parameter", async () => {
    expect(await readAsync(await getRestAsync(createRequest("/api/v1/users/me")))).toMatchObject({
      status: 200,
      body: { id: "service:claudius" },
    });
  });

  test("a picture larger than a usual request body is stored", async () => {
    const content = randomBytes(300_000);
    const created = await readAsync(
      await postRestAsync(
        createRequest("/api/v1/medias", {
          method: "POST",
          body: { fileName: "noise.png", contentType: "image/png", contentBase64: content.toString("base64") },
        }),
      ),
    );
    expect(created.status).toBe(200);
    const [stored] = await (database.current as ReturnType<typeof createDb>).query.medias.findMany();
    expect(stored?.content.equals(content)).toBe(true);
    expect(stored?.creatorId).toBe("service:claudius");
  });

  test("false in a query is false", async () => {
    const db = createDb();
    database.current = db;
    await db.insert(users).values({ id: "someone-else", name: "someone else" });
    await db.insert(medias).values({
      id: "theirs",
      name: "theirs.png",
      content: Buffer.from("picture"),
      contentType: "image/png",
      size: 7,
      creatorId: "someone-else",
    });

    const countAsync = async (includeFromAllUsers: string) => {
      const path = `/api/v1/medias?includeFromAllUsers=${includeFromAllUsers}&page=1&pageSize=10`;
      const { body } = await readAsync(await getRestAsync(createRequest(path)));
      return (body as { totalCount: number }).totalCount;
    };
    expect(await countAsync("true")).toBe(1);
    expect(await countAsync("false")).toBe(0);
  });
});
