import { z } from "zod/v4";

import { integrationKinds, searchEngineTypes } from "@homarr/definitions";

export const getPaginatedOutput = z.object({
  items: z.array(
    z.object({
      type: z.enum(searchEngineTypes),
      id: z.string(),
      name: z.string(),
      iconUrl: z.string(),
      short: z.string(),
      description: z.string().nullable(),
      urlTemplate: z.string().nullable(),
      integrationId: z.string().nullable(),
    }),
  ),
  totalCount: z.number(),
});

export const byIdOutput = z.union([
  z.object({
    type: z.literal("fromIntegration"),
    integrationId: z.string(),
    id: z.string(),
    name: z.string(),
    iconUrl: z.string(),
    short: z.string(),
    description: z.string().nullable(),
    urlTemplate: z.string().nullable(),
  }),
  z.object({
    type: z.literal("generic"),
    urlTemplate: z.string(),
    id: z.string(),
    name: z.string(),
    iconUrl: z.string(),
    short: z.string(),
    description: z.string().nullable(),
    integrationId: z.string().nullable(),
  }),
]);

export const getDefaultSearchEngineOutput = z
  .object({
    type: z.enum(searchEngineTypes),
    id: z.string(),
    name: z.string(),
    iconUrl: z.string(),
    short: z.string(),
    description: z.string().nullable(),
    urlTemplate: z.string().nullable(),
    integrationId: z.string().nullable(),
    integration: z.object({ id: z.string(), url: z.string(), kind: z.enum(integrationKinds) }).nullable(),
  })
  .nullable()
  .optional();

export const searchOutput = z.array(
  z.object({
    type: z.enum(searchEngineTypes),
    id: z.string(),
    name: z.string(),
    iconUrl: z.string(),
    short: z.string(),
    description: z.string().nullable(),
    urlTemplate: z.string().nullable(),
    integrationId: z.string().nullable(),
    integration: z.object({ id: z.string(), url: z.string(), kind: z.enum(integrationKinds) }).nullable(),
  }),
);
