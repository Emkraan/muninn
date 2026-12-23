import type { generateOpenApiDocument } from "trpc-to-openapi";
import { z } from "zod/v4";

import type { GroupPermissionKey } from "@homarr/definitions";

type Paths = NonNullable<Parameters<typeof generateOpenApiDocument>[1]["paths"]>;

const errorSchema = z.object({ error: z.string() });
const security = [{ apikey: [] }];
const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: errorSchema } },
});

/**
 * Operations that send or receive a file. tRPC only speaks JSON, so these are
 * Next.js routes under apps/nextjs/src/app/api and are described here by hand.
 */
export const fileRoutePaths = {
  "/api/v1/audit/export": {
    get: {
      operationId: "export_audit_log",
      summary: "Download the audit log as a CSV file.",
      tags: ["audit"],
      security,
      requestParams: {
        query: z.object({
          actor: z.string().optional().describe("Only entries whose email address contains this text."),
          action: z.string().optional().describe("Only entries whose action contains this text."),
          start: z.iso.datetime().optional().describe("Only entries at or after this time."),
          end: z.iso.datetime().optional().describe("Only entries at or before this time."),
        }),
      },
      responses: {
        200: { description: "The CSV file", content: { "text/csv": { schema: z.string() } } },
        403: errorResponse("Insufficient access"),
      },
      "x-permission": "other-audit-export" satisfies GroupPermissionKey,
    },
  },
  "/api/v1/backup/export": {
    get: {
      operationId: "export_backup",
      summary: "Download a backup of the database as a zip file.",
      description:
        "Only for SQLite databases. The file does not carry the encryption key, so stored secrets can be restored " +
        "on a deployment that uses the same SECRET_ENCRYPTION_KEY.",
      tags: ["backup"],
      security,
      responses: {
        200: {
          description: "The zip file",
          content: { "application/zip": { schema: z.string().meta({ format: "binary" }) } },
        },
        400: errorResponse("The database is not SQLite"),
        403: errorResponse("Insufficient access"),
        500: errorResponse("The backup could not be made"),
      },
      "x-permission": "other-manage-backup" satisfies GroupPermissionKey,
    },
  },
  "/api/v1/backup/import": {
    post: {
      operationId: "restore_backup",
      summary: "Replace the database with a backup and restart the server.",
      description: "Only for SQLite databases.",
      tags: ["backup"],
      security,
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: z.object({
              file: z.string().meta({ format: "binary", description: "A zip file made by export_backup." }),
            }),
          },
        },
      },
      responses: {
        200: {
          description: "Restored; the server is restarting",
          content: { "application/json": { schema: z.object({ success: z.literal(true), message: z.string() }) } },
        },
        400: errorResponse("The file is not a usable backup"),
        403: errorResponse("Insufficient access"),
        500: errorResponse("The backup could not be restored"),
      },
      "x-permission": "other-manage-backup" satisfies GroupPermissionKey,
      "x-confirm": "Replace the whole database with this backup and restart the server?",
    },
  },
} satisfies Paths;
