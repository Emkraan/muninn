import { z } from "zod/v4";

import type { AnyMappedTestConnectionError, MappedCertificate, MappedError } from "./map-test-connection-error";

const causeSchema: z.ZodType<MappedError> = z
  .object({
    name: z.string(),
    message: z.string(),
    metadata: z.array(z.object({ key: z.string(), value: z.union([z.string(), z.number(), z.boolean()]) })),
    get cause(): z.ZodOptional<z.ZodType<MappedError>> {
      return causeSchema.optional();
    },
  })
  .meta({ id: "ConnectionErrorCause" });

const certificateSchema: z.ZodType<MappedCertificate> = z
  .object({
    isSelfSigned: z.boolean(),
    issuer: z.string(),
    get issuerCertificate(): z.ZodOptional<z.ZodType<MappedCertificate>> {
      return certificateSchema.optional();
    },
    subject: z.string(),
    serialNumber: z.string(),
    validFrom: z.date(),
    validTo: z.date(),
    fingerprint: z.string(),
    pem: z.string(),
  })
  .meta({ id: "ConnectionErrorCertificate" });

const baseSchema = z.object({ name: z.string(), message: z.string(), cause: causeSchema.optional() });

/** Why a connection test failed, as {@link AnyMappedTestConnectionError} describes it. */
export const testConnectionErrorSchema: z.ZodType<AnyMappedTestConnectionError> = z
  .discriminatedUnion("type", [
    baseSchema.extend({ type: z.literal("unknown"), data: z.undefined() }),
    baseSchema.extend({ type: z.literal("parse"), data: z.undefined() }),
    baseSchema.extend({
      type: z.literal("certificate"),
      data: z.object({
        type: z.literal("certificate"),
        reason: z.enum(["expired", "hostnameMismatch", "notYetValid", "untrusted"]),
        certificate: certificateSchema,
      }),
    }),
    baseSchema.extend({
      type: z.literal("request"),
      data: z.object({
        type: z.enum(["timeout", "connection", "dns"]),
        reason: z.enum([
          "timeout",
          "hostUnreachable",
          "networkUnreachable",
          "refused",
          "reset",
          "notFound",
          "noAnswer",
          "aborted",
        ]),
      }),
    }),
    baseSchema.extend({
      type: z.literal("authorization"),
      data: z.object({ statusCode: z.number(), reason: z.enum(["unauthorized", "forbidden"]) }),
    }),
    baseSchema.extend({
      type: z.literal("statusCode"),
      data: z.object({
        statusCode: z.number(),
        reason: z.enum([
          "other",
          "notFound",
          "badRequest",
          "tooManyRequests",
          "internalServerError",
          "serviceUnavailable",
          "gatewayTimeout",
        ]),
        url: z.string(),
      }),
    }),
  ])
  .meta({ id: "ConnectionError" });

/** Saving tests the connection first, so the answer is the saved id or the reason nothing was saved. */
export const savedIntegrationSchema = z.union([
  z.object({ id: z.string() }),
  z.object({ error: testConnectionErrorSchema }),
]);
