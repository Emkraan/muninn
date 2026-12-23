import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AnyRouter } from "@trpc/server";
import { generateOpenApiDocument } from "trpc-to-openapi";
import type { z } from "zod/v4";

import { API_KEY_HEADER_NAME } from "@homarr/auth/api-key";
import { createDocumentationLink } from "@homarr/definitions";

import { fileRoutePaths } from "./open-api-file-routes";
import { appRouter } from "./root";
import type { AccessMeta } from "./trpc";

/**
 * Single source of truth for the documented API version.
 *
 * Resolution order (drift-proof, so the doc version always tracks the shipped
 * build instead of a hand-edited literal):
 *   1. HOMARR_VERSION env - injected at build time from the repo-root VERSION
 *      file (see next.config.ts / .github/workflows/build-and-deploy.yml).
 *   2. The repo-root VERSION file read directly - covers dev servers, tests and
 *      any non-Next consumer of this module.
 *   3. A neutral fallback if neither is resolvable.
 */
function resolveAppVersion(): string {
  const envVersion = process.env.HOMARR_VERSION?.trim();
  if (envVersion && envVersion !== "unknown") {
    return envVersion;
  }

  try {
    const moduleDir = dirname(fileURLToPath(import.meta.url));
    // packages/api/src -> repo root
    const version = readFileSync(join(moduleDir, "..", "..", "..", "VERSION"), "utf8").trim();
    if (version.length > 0) {
      return version;
    }
  } catch {
    // VERSION file not resolvable in this runtime (e.g. bundled) - fall through.
  }

  return "0.0.0";
}

export const openApiVersion = resolveAppVersion();

const methods = ["get", "post", "put", "patch", "delete"] as const;

type Operation = Record<string, unknown> & {
  security?: Record<string, string[]>[];
  description?: string;
  responses: Record<string, unknown>;
};

/**
 * Loads every nested router of a tRPC router and returns all its procedures.
 * tRPC only knows the procedures of a lazy router once that router was used.
 */
export const loadProceduresAsync = async (router: AnyRouter) => {
  const definition = router._def;
  // Loading one router can reveal further lazy ones inside it.
  while (Object.keys(definition.lazy).length > 0) {
    await Promise.all(Object.values(definition.lazy).map(async (lazyRouter) => await lazyRouter.load()));
  }
  return definition.procedures as unknown as Record<string, LoadedProcedure>;
};

interface LoadedProcedure {
  _def: {
    type: "query" | "mutation" | "subscription";
    meta?: AccessMeta & { openapi?: { method: string; path: string } };
    output?: z.ZodType;
  };
}

const countPathParameters = (path: string | undefined) => path?.match(/\{/g)?.length ?? 0;

const createOpenApiRouterAsync = async () => {
  const procedures = await loadProceduresAsync(appRouter);

  // The request handler takes the first path that fits, so /api/users/me has to
  // come before /api/users/{userId}.
  const sortedProcedures = Object.fromEntries(
    Object.entries(procedures).toSorted(
      ([, first], [, second]) =>
        countPathParameters(first._def.meta?.openapi?.path) - countPathParameters(second._def.meta?.openapi?.path),
    ),
  );

  return Object.assign({}, appRouter, {
    _def: { ...appRouter._def, procedures: sortedProcedures },
  }) as unknown as typeof appRouter;
};

let openApiRouterPromise: ReturnType<typeof createOpenApiRouterAsync> | null = null;

/**
 * The live router, ready for the REST handler. There is no second list of
 * routers to keep in step: a procedure is on the REST surface when its own
 * metadata says so, and api-surface.spec.ts fails when it is neither there nor
 * in api-exemptions.json.
 */
export const getOpenApiRouterAsync = async () => await (openApiRouterPromise ??= createOpenApiRouterAsync());

/** Drops what zod writes for a field that is always undefined; JSON never carries such a field. */
const removeUndefinedFields = (node: unknown): void => {
  if (typeof node !== "object" || node === null) return;

  const { properties } = node as { properties?: Record<string, { not?: object }> };
  for (const [name, schema] of Object.entries(properties ?? {})) {
    if (schema.not && Object.keys(schema.not).length === 0) delete properties?.[name];
  }
  Object.values(node).forEach(removeUndefinedFields);
};

/** Adds what the generator cannot know: access, consequences and answers without a body. */
const describeOperations = (
  paths: Record<string, Partial<Record<(typeof methods)[number], Operation>>>,
  procedures: Awaited<ReturnType<typeof loadProceduresAsync>>,
) => {
  for (const { _def: definition } of Object.values(procedures)) {
    const { openapi, permission, access, confirm } = definition.meta ?? {};
    if (!openapi) continue;

    const operation = paths[openapi.path]?.[openapi.method.toLowerCase() as (typeof methods)[number]];
    if (!operation) continue;

    if (definition.output?.type === "void") {
      operation.responses["200"] = { description: "Done. The answer has no body." };
    }

    operation["x-permission"] = permission ?? null;
    if (access) {
      operation["x-access"] = access;
      operation.description = `Needs: ${access}`;
    }
    if (confirm) operation["x-confirm"] = confirm;
    // Also answers without a key, for example for what a public board shows.
    if (permission === undefined) operation.security = [{}, ...(operation.security ?? [])];
  }
};

/**
 * @param base Where the server is reached: an origin, a path prefix, or an
 * empty string for the address the document itself was read from.
 */
export const openApiDocumentAsync = async (base: string) => {
  const router = await getOpenApiRouterAsync();
  const document = generateOpenApiDocument(router, {
    title: "Muninn API",
    description:
      "REST API for automating Muninn, a self-hosted dashboard for your homelab and server fleet. " +
      "It covers everything the web page can do. " +
      "x-permission names the permission an operation needs, or null when any signed-in caller may use it. " +
      "x-access says what else is needed when it depends on the board, app, integration or person asked for. " +
      "x-confirm is the question to ask before an operation that deletes something or cannot be undone. " +
      "The same tools are available to AI assistants through the Model Context Protocol (MCP) endpoint at /api/mcp.",
    version: openApiVersion,
    contact: {
      name: "Muninn",
      url: "https://github.com/Emkraan/muninn",
    },
    license: {
      name: "Apache-2.0",
      url: "https://github.com/Emkraan/muninn/blob/main/LICENSE",
    },
    baseUrl: base === "" ? "/" : base,
    docsUrl: createDocumentationLink("/api-reference"),
    paths: fileRoutePaths,
    securitySchemes: {
      apikey: {
        type: "apiKey",
        name: API_KEY_HEADER_NAME,
        description: "API key which can be obtained in the Muninn administration dashboard",
        in: "header",
      },
    },
  });

  removeUndefinedFields(document);
  describeOperations(document.paths as Parameters<typeof describeOperations>[0], await loadProceduresAsync(appRouter));

  // Scalar / Redoc render `info["x-logo"].url` as the reference logo. This is a
  // spec extension, so it is attached after generation rather than via options.
  const info = document.info as typeof document.info & {
    "x-logo"?: { url: string; altText?: string };
  };
  info["x-logo"] = {
    url: `${base}/logo/logo.png`,
    altText: "Muninn",
  };

  return document;
};
