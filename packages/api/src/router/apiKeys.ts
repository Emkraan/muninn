import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import { randomBytes } from "crypto";

import { hashPasswordAsync } from "@homarr/auth";
import { getServicePrincipalIds, isServicePrincipalId } from "@homarr/auth/api-key";
import { generateSecureRandomToken } from "@homarr/common/server";
import { and, eq } from "@homarr/db";
import { apiKeys } from "@homarr/db/schema";
import type { Session } from "@homarr/auth";
import { getPermissionsWithChildren, groupPermissionKeys } from "@homarr/definitions";
import { apiKeyCreateSchema, apiKeyUpdateSchema, defaultApiKeyScopes } from "@homarr/validation/api-key";

import { createTRPCRouter, permissionRequiredProcedure, protectedProcedure } from "../trpc";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * A person may always make a key for what they hold. A key may only do so when
 * it was given the key-management permission, otherwise one leaked key could
 * make others that outlive it.
 */
const throwIfKeyMayNotManageKeys = (session: Session) => {
  if (session.isApiKey && !session.user.permissions.includes("other-manage-api-keys")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This API key may not manage API keys" });
  }
};

export const apiKeysRouter = createTRPCRouter({
  getAll: permissionRequiredProcedure
    .requiresPermission("other-manage-api-keys")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/api-keys",
        operationId: "list_api_keys",
        summary: "List API keys, never their values.",
        tags: ["apiKeys"],
        protect: true,
      },
      mcp: { enabled: true, description: "List all API keys (admin only)" },
    })
    .output(
      z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          scopes: z.string().nullable(),
          expiresAt: z.date().nullable(),
          createdAt: z.date().nullable(),
          lastUsedAt: z.date().nullable(),
          managed: z
            .enum(["user", "deployment"])
            .describe(
              "deployment: set by an environment variable of the server, so it cannot be changed or deleted here.",
            ),
          user: z.object({
            id: z.string(),
            name: z.string().nullable(),
            image: z.string().nullable(),
            email: z.string().nullable(),
          }),
        }),
      ),
    )
    .query(async ({ ctx }) => {
      const userKeys = await ctx.db.query.apiKeys.findMany({
        columns: {
          id: true,
          name: true,
          scopes: true,
          expiresAt: true,
          createdAt: true,
          lastUsedAt: true,
          apiKey: false,
        },
        with: {
          user: {
            columns: {
              id: true,
              name: true,
              image: true,
              email: true,
            },
          },
        },
      });

      const serviceKeys = getServicePrincipalIds().map((principalId) => ({
        id: principalId,
        name: principalId,
        scopes: JSON.stringify(groupPermissionKeys),
        expiresAt: null,
        createdAt: null,
        lastUsedAt: null,
        managed: "deployment" as const,
        user: { id: principalId, name: principalId, image: null, email: null },
      }));

      return [...serviceKeys, ...userKeys.map((userKey) => ({ ...userKey, managed: "user" as const }))];
    }),
  // Decoupled from the "admin" permission: any authenticated user may mint a key,
  // but only for scopes they themselves hold (validated below) and always bound
  // to their own userId. This fits the per-user Access model - a key can never
  // grant more than its creator already has.
  create: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/api-keys",
        operationId: "create_api_key",
        summary: "Create an API key and return it once.",
        tags: ["apiKeys"],
        protect: true,
      },
      access: "The scopes you ask for must be yours. An API key also needs other-manage-api-keys.",
      mcp: {
        enabled: true,
        description:
          "Create a scoped API key for the current user. Input: name (string), scopes (permission keys, defaults to a read-only set), expiresInDays (number or null for never).",
      },
    })
    .input(apiKeyCreateSchema)
    .output(
      z.object({
        id: z.string(),
        token: z.string().describe("The key to send in the ApiKey header. It is shown only here."),
        // Old name of token; goes away with the release after the one that added token.
        apiKey: z.string().meta({ deprecated: true, description: "Old name of token." }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      throwIfKeyMayNotManageKeys(ctx.session);

      // Privilege-escalation guard: every requested scope (and its implied
      // children) must be covered by the caller's own live permissions.
      // An empty list would be stored like a key from before scopes existed, which may do everything.
      const scopes = input.scopes.length > 0 ? input.scopes : defaultApiKeyScopes;
      const callerPermissions = new Set(ctx.session.user.permissions);
      const requestedPermissions = getPermissionsWithChildren(scopes);
      const escalating = requestedPermissions.filter((permission) => !callerPermissions.has(permission));
      if (escalating.length > 0) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `Cannot create an API key with permissions you do not have: ${escalating.join(", ")}`,
        });
      }

      const id = randomBytes(4).toString("hex");
      const token = generateSecureRandomToken(24);
      const hashedToken = await hashPasswordAsync(token);
      const expiresAt =
        input.expiresInDays === null || input.expiresInDays === undefined
          ? null
          : new Date(Date.now() + input.expiresInDays * MS_PER_DAY);

      await ctx.db.insert(apiKeys).values({
        id,
        apiKey: hashedToken,
        userId: ctx.session.user.id,
        name: input.name,
        // Persist the explicitly requested scopes (not the expanded set) as JSON.
        scopes: JSON.stringify(scopes),
        expiresAt,
      });
      const secret = `${id}.${token}`;
      return { id, token: secret, apiKey: secret };
    }),
  // Edit the scopes of an EXISTING key. Owner-bound: a caller may only edit
  // their own keys, and the same escalation guard as create applies, so a key
  // can never be widened beyond what its owner holds. Only the scopes column is
  // written; the key secret is never rotated (existing clients keep working).
  update: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/api-keys/{id}",
        operationId: "update_api_key_scopes",
        summary: "Change what one of your own API keys may do.",
        tags: ["apiKeys"],
        protect: true,
      },
      access: "Your own key. An API key also needs other-manage-api-keys.",
      mcp: {
        enabled: true,
        description: "Update the scopes of one of your own API keys. Input: id (string), scopes (permission keys).",
      },
    })
    .input(apiKeyUpdateSchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      throwIfKeyMayNotManageKeys(ctx.session);

      const callerPermissions = new Set(ctx.session.user.permissions);
      const requestedPermissions = getPermissionsWithChildren(input.scopes);
      const escalating = requestedPermissions.filter((permission) => !callerPermissions.has(permission));
      if (escalating.length > 0) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `Cannot grant an API key permissions you do not have: ${escalating.join(", ")}`,
        });
      }

      // Owner-bound: confirm the key exists AND belongs to the caller before writing.
      const existing = await ctx.db.query.apiKeys.findFirst({
        where: and(eq(apiKeys.id, input.id), eq(apiKeys.userId, ctx.session.user.id)),
        columns: { id: true },
      });
      if (!existing) {
        throw new TRPCError({ code: "NOT_FOUND", message: "API key not found" });
      }

      await ctx.db
        .update(apiKeys)
        .set({ scopes: JSON.stringify(input.scopes) })
        .where(eq(apiKeys.id, input.id));
    }),
  delete: permissionRequiredProcedure
    .requiresPermission("other-manage-api-keys")
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/api-keys/{apiKeyId}",
        operationId: "delete_api_key",
        summary: "Delete an API key.",
        tags: ["apiKeys"],
        protect: true,
      },
      confirm: "Delete this API key? Whatever uses it stops working.",
      mcp: {
        enabled: true,
        description: "Delete an API key by ID (admin only). REQUIRED: apiKeyId (string)",
      },
    })
    .input(z.object({ apiKeyId: z.string() }))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      if (isServicePrincipalId(input.apiKeyId)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This key is set by an environment variable of the server and can only be removed there",
        });
      }

      // NB: no `.limit(1)` here. `apiKeys.id` is the primary key so the WHERE
      // already matches at most one row, and `DELETE ... LIMIT` is a syntax
      // error on postgres (it is only tolerated by this better-sqlite3 build),
      // which made this mutation reject on the shared-postgres deployment.
      await ctx.db.delete(apiKeys).where(eq(apiKeys.id, input.apiKeyId));
    }),
});
