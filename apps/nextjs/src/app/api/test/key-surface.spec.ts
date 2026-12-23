// @vitest-environment node
import { randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { getOpenApiRouterAsync } from "@homarr/api/open-api";
import { medias, users } from "@homarr/db/schema";
import { createDb } from "@homarr/db/test";

import { GET as getRestAsync, POST as postRestAsync, PUT as putRestAsync } from "../[...trpc]/route";
import { GET as exportAuditAsync } from "../audit/export/route";
import { GET as getDocumentAsync } from "../openapi.json/route";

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
vi.mock("@homarr/auth/next", () => ({ auth: () => null }));

const key = randomBytes(24).toString("hex");

const createRequest = (
  path: string,
  { body, method = "GET", apiKey = key as string | null, ...headers } = {} as {
    method?: string;
    body?: unknown;
    apiKey?: string | null;
    "x-forwarded-prefix"?: string;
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

  test("a wrong key is refused everywhere, also where no key is needed", async () => {
    const wrongKey = randomBytes(24).toString("hex");
    expect((await getRestAsync(createRequest("/api/groups", { apiKey: wrongKey }))).status).toBe(401);
    expect((await getRestAsync(createRequest("/api/boards", { apiKey: wrongKey }))).status).toBe(401);
    expect((await exportAuditAsync(createRequest("/api/audit/export", { apiKey: wrongKey }))).status).toBe(403);
  });

  test("without a key protected operations answer 401 and the file routes 403", async () => {
    expect((await getRestAsync(createRequest("/api/groups", { apiKey: null }))).status).toBe(401);
    expect((await exportAuditAsync(createRequest("/api/audit/export", { apiKey: null }))).status).toBe(403);
  });

  test("a scoped key does what its scopes say and nothing else", async () => {
    const created = await readAsync(
      await postRestAsync(
        createRequest("/api/api-keys", { method: "POST", body: { name: "audit", scopes: ["other-audit-export"] } }),
      ),
    );
    expect(created.status).toBe(200);
    const { token } = created.body as { token: string };

    expect((await exportAuditAsync(createRequest("/api/audit/export", { apiKey: token }))).status).toBe(200);
    expect((await getRestAsync(createRequest("/api/audit", { apiKey: token }))).status).toBe(200);
    expect((await getRestAsync(createRequest("/api/api-keys", { apiKey: token }))).status).toBe(403);
    const second = createRequest("/api/api-keys", {
      method: "POST",
      apiKey: token,
      body: { name: "another", scopes: ["other-audit-export"] },
    });
    expect((await postRestAsync(second)).status).toBe(403);
  });

  test("a group is made, filled and handed over", async () => {
    const created = await readAsync(
      await postRestAsync(createRequest("/api/groups", { method: "POST", body: { name: "Operators" } })),
    );
    expect(created.status).toBe(200);
    const groupId = created.body as string;

    const permissions = createRequest(`/api/groups/${groupId}/permissions`, {
      method: "PUT",
      body: { permissions: ["other-view-logs"] },
    });
    expect((await putRestAsync(permissions)).status).toBe(200);
    expect(await readAsync(await getRestAsync(createRequest(`/api/groups/${groupId}`)))).toMatchObject({
      status: 200,
      body: { name: "Operators", permissions: ["other-view-logs"] },
    });
  });

  test("the fixed path wins over the one with a parameter", async () => {
    expect(await readAsync(await getRestAsync(createRequest("/api/users/me")))).toMatchObject({
      status: 200,
      body: { id: "service:claudius" },
    });
  });

  test("a picture larger than a usual request body is stored", async () => {
    const content = randomBytes(300_000);
    const created = await readAsync(
      await postRestAsync(
        createRequest("/api/medias", {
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
      const path = `/api/medias?includeFromAllUsers=${includeFromAllUsers}&page=1&pageSize=10`;
      const { body } = await readAsync(await getRestAsync(createRequest(path)));
      return (body as { totalCount: number }).totalCount;
    };
    expect(await countAsync("true")).toBe(1);
    expect(await countAsync("false")).toBe(0);
  });
});
