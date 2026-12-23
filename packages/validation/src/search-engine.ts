import type { ZodTypeAny } from "zod/v4";
import { z } from "zod/v4";

import type { SearchEngineType } from "@homarr/definitions";

const genericSearchEngine = z.object({
  type: z.literal("generic" satisfies SearchEngineType),
  urlTemplate: z.string().min(1).startsWith("http").includes("%s"), // Only allow http and https for security reasons (javascript: is not allowed)
});

const fromIntegrationSearchEngine = z.object({
  type: z.literal("fromIntegration" satisfies SearchEngineType),
  integrationId: z.string().optional(),
});

const baseSearchEngineManageSchema = z.object({
  name: z.string().min(1).max(64),
  short: z.string().min(1).max(8),
  iconUrl: z.string().min(1),
  description: z.string().max(512).nullable(),
});

const createManageSearchEngineSchema = <T extends ZodTypeAny>(
  callback: (schema: typeof baseSearchEngineManageSchema) => T,
) =>
  z
    .discriminatedUnion("type", [genericSearchEngine, fromIntegrationSearchEngine])
    .and(callback(baseSearchEngineManageSchema));

export const searchEngineManageSchema = createManageSearchEngineSchema((schema) => schema);

export const searchEngineEditSchema = createManageSearchEngineSchema((schema) =>
  schema
    .extend({
      id: z.string(),
    })
    .omit({ short: true }),
);

// The form schemas above are a union, which an OpenAPI request body or path
// cannot describe as one object. These take the same fields flat and hand them
// to the form schema, so there is still one set of rules.
const searchEngineRequestShape = {
  type: z.enum(["generic", "fromIntegration"] satisfies SearchEngineType[]),
  urlTemplate: z
    .string()
    .optional()
    .describe("Address to open, with %s where the search goes. Needed when type is generic."),
  integrationId: z.string().optional().describe("Integration to search in. Used when type is fromIntegration."),
};

const parseWith = <TSchema extends z.ZodType>(schema: TSchema, value: unknown, context: z.RefinementCtx) => {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  for (const issue of result.error.issues) {
    context.addIssue({ code: "custom", message: issue.message, path: issue.path });
  }
  return z.NEVER;
};

export const searchEngineCreateRequestSchema = baseSearchEngineManageSchema
  .extend(searchEngineRequestShape)
  .transform((value, context) => parseWith(searchEngineManageSchema, value, context));

export const searchEngineUpdateRequestSchema = baseSearchEngineManageSchema
  .omit({ short: true })
  .extend({ ...searchEngineRequestShape, id: z.string() })
  .transform((value, context) => parseWith(searchEngineEditSchema, value, context));
