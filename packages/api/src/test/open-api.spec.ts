// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test, vi } from "vitest";

import { groupPermissionKeys } from "@homarr/definitions";

import { loadProceduresAsync, openApiDocumentAsync, openApiVersion } from "../open-api";
import { createCommittedDocumentAsync } from "../open-api-committed";
import { appRouter } from "../root";
import { createTRPCRouter, protectedProcedure } from "../trpc";

vi.mock("@homarr/auth", async () => {
  const security = await import("@homarr/auth/security");
  return { ...security, auth: () => null };
});

const repositoryRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const appDirectory = join(repositoryRoot, "apps/nextjs/src/app");

interface Exemption {
  method: string;
  path: string;
  kind: string;
  reason: string;
}

interface Operation {
  operationId: string;
  summary: string;
  tags: string[];
  security: Record<string, string[]>[];
  responses: Record<string, { description: string; content?: Record<string, { schema: object }> }>;
  requestBody?: { content: Record<string, { schema: object }> };
  "x-permission": string | null;
  "x-confirm"?: string;
}

const exemptions = JSON.parse(readFileSync(join(repositoryRoot, "api-exemptions.json"), "utf8")) as Exemption[];

const getOperationsAsync = async () => {
  const document = await openApiDocumentAsync("");
  return Object.entries(document.paths ?? {}).flatMap(([path, operations]) =>
    Object.entries(operations as unknown as Record<string, Operation>).map(([method, operation]) => ({
      name: `${method.toUpperCase()} ${path}`,
      operation,
    })),
  );
};

type Procedures = Awaited<ReturnType<typeof loadProceduresAsync>>;

/** What a tRPC procedure is called over HTTP: under its REST path, or by its name when it has none. */
const getProcedureRoutes = (procedures: Procedures) =>
  Object.entries(procedures).map(([name, { _def: definition }]) => {
    const { openapi } = definition.meta ?? {};
    if (openapi) return `${openapi.method} ${openapi.path}`;
    return `${definition.type === "mutation" ? "POST" : "GET"} /api/trpc/${name}`;
  });

const findRouteFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findRouteFiles(path);
    return /^route\.tsx?$/.test(entry.name) ? [path] : [];
  });

// These serve the procedures, which are compared one by one. /api/[...trpc] is the earlier
// address of the same operations and passes every request on to the handler of /api/v1.
const procedureRoutes = ["/api/v1/[...trpc]", "/api/[...trpc]", "/api/trpc/[trpc]"];

const getFileRoutes = () =>
  findRouteFiles(appDirectory).flatMap((file) => {
    const path = `/${relative(appDirectory, join(file, "..")).replaceAll("\\", "/")}`;
    if (procedureRoutes.includes(path)) return [];
    const exportLines = readFileSync(file, "utf8").match(/^export (?:\{[^}]*\}|(?:async )?function \w+|const \w+)/gm);
    const methods = exportLines?.join(" ").match(/\b(?:GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
    return methods.map((method) => `${method} ${path}`);
  });

const compareSurface = (routes: string[], documented: string[], exempt: string[]) => ({
  // The web page has its own address for some documented operations, without /v1.
  neither: routes.filter(
    (route) =>
      !documented.includes(route) &&
      !documented.includes(route.replace(" /api/", " /api/v1/")) &&
      !exempt.includes(route),
  ),
  both: exempt.filter((route) => documented.includes(route)),
  deadOperations: documented.filter((route) => !routes.includes(route)),
  deadExemptions: exempt.filter((route) => !routes.includes(route)),
});

// The first load of all routers takes longer than one test may.
beforeAll(async () => {
  await loadProceduresAsync(appRouter);
}, 120_000);

describe("API surface", () => {
  test("every route is in the document or in api-exemptions.json, and nothing in them is dead", async () => {
    const routes = [...getProcedureRoutes(await loadProceduresAsync(appRouter)), ...getFileRoutes()];
    const documented = (await getOperationsAsync()).map(({ name }) => name);
    const exempt = exemptions.map(({ method, path }) => `${method} ${path}`);

    expect(routes.length).toBeGreaterThan(250);
    expect(new Set(routes).size).toBe(routes.length);
    expect(new Set(exempt).size).toBe(exempt.length);
    expect(compareSurface(routes, documented, exempt)).toEqual({
      neither: [],
      both: [],
      deadOperations: [],
      deadExemptions: [],
    });
  });

  test("a new procedure without a REST route or an exemption is reported", async () => {
    const router = createTRPCRouter({ added: createTRPCRouter({ secretly: protectedProcedure.query(() => null) }) });
    const routes = getProcedureRoutes(await loadProceduresAsync(router));

    expect(compareSurface(routes, [], []).neither).toEqual(["GET /api/trpc/added.secretly"]);
  });

  test("the address of the web page is covered only by the same operation under /api/v1", () => {
    const routes = ["GET /api/report", "POST /api/report", "GET /api/loose"];

    expect(compareSurface(routes, ["GET /api/v1/report"], []).neither).toEqual(["POST /api/report", "GET /api/loose"]);
  });

  test("entries that no longer have a route are reported", () => {
    const result = compareSurface([], ["GET /api/gone"], ["POST /api/trpc/gone.too"]);

    expect(result.deadOperations).toEqual(["GET /api/gone"]);
    expect(result.deadExemptions).toEqual(["POST /api/trpc/gone.too"]);
  });

  test("exemptions have a known kind and name operations that exist", async () => {
    const operationIds = (await getOperationsAsync()).map(({ operation }) => operation.operationId);

    for (const { path, kind, reason } of exemptions) {
      expect(["browser", "consent", "device", "public"], path).toContain(kind);
      expect(reason.length, path).toBeGreaterThan(10);
      for (const operationId of reason.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) {
        expect(operationIds, path).toContain(operationId);
      }
    }
  });
});

describe("OpenAPI document", () => {
  test("openapi.json is what the code generates (pnpm -F @homarr/api codegen:openapi)", async () => {
    const path = join(repositoryRoot, "openapi.json");
    expect(existsSync(path)).toBe(true);
    // Compared as a boolean: a diff of the whole document would bury the message.
    expect(readFileSync(path, "utf8") === (await createCommittedDocumentAsync())).toBe(true);
  });

  test("carries the version of the build and Muninn's own identity", async () => {
    const { info, servers } = await openApiDocumentAsync("/muninn");

    expect(info.version).toBe(openApiVersion);
    expect(openApiVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(info.title).toBe("Muninn API");
    expect(info.contact?.url).toBe("https://github.com/Emkraan/muninn");
    expect(info.license?.name).toBe("Apache-2.0");
    expect((info as { "x-logo"?: { url: string } })["x-logo"]?.url).toBe("/muninn/logo/logo.png");
    expect(servers).toEqual([{ url: "/muninn" }]);
    expect((await openApiDocumentAsync("")).servers).toEqual([{ url: "/" }]);
  });

  test("every operation says what it is, what it needs and what it answers", async () => {
    const operations = await getOperationsAsync();
    const operationIds = operations.map(({ operation }) => operation.operationId);
    expect(new Set(operationIds).size).toBe(operationIds.length);

    for (const { name, operation } of operations) {
      expect(name).toMatch(/^[A-Z]+ \/api\/v1\//);
      expect(operation.operationId, name).toMatch(/^[a-z]+(_[a-z]+)+$/);
      expect(operation.summary, name).toMatch(/^[A-Z][^\n]+\.$/);
      expect(operation.tags.length, name).toBe(1);
      expect(operation.security, name).toEqual([{ apikey: [] }]);

      const permission = operation["x-permission"];
      if (permission !== null) expect(groupPermissionKeys, name).toContain(permission);

      const { content } = operation.responses["200"] ?? {};
      const schemas = Object.values(content ?? {}).concat(Object.values(operation.requestBody?.content ?? {}));
      for (const { schema } of schemas) expect(Object.keys(schema).length, name).toBeGreaterThan(0);
    }
  });

  test("operations that delete ask for confirmation", async () => {
    for (const { name, operation } of await getOperationsAsync()) {
      if (!name.startsWith("DELETE ") && !/^(delete|remove|revoke|restore)_/.test(operation.operationId)) continue;
      expect(operation["x-confirm"], name).toMatch(/\?/);
    }
  });

  test("x-permission is the permission the procedure itself checks", async () => {
    const operations = new Map((await getOperationsAsync()).map(({ name, operation }) => [name, operation]));

    for (const [name, { _def: definition }] of Object.entries(await loadProceduresAsync(appRouter))) {
      const { openapi, permission } = definition.meta ?? {};
      if (!openapi) continue;
      const operation = operations.get(`${openapi.method} ${openapi.path}`);
      expect(operation?.["x-permission"], name).toBe(permission ?? null);
    }
  });
});
