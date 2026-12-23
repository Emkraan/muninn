import { z } from "zod/v4";

import { anyValue } from "@homarr/validation/any-value";

export const allOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    iconUrl: z.string().nullable(),
    url: z.string(),
    method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH"]),
    displayType: z.enum([
      "raw",
      "singleValue",
      "keyValue",
      "table",
      "statGrid",
      "progressBars",
      "statusIndicator",
      "countGrid",
      "actionButton",
      "customJsx",
    ]),
    authType: z.enum(["none", "bearer", "basic", "apiKeyHeader", "apiKeyQuery"]),
    enabled: z.boolean(),
  }),
);

export const byIdOutput = z.object({
  enabled: z.boolean(),
  displayConfig: z.record(
    z.string(),
    anyValue("Each display type has its own settings; get_custom_widget_schema describes them."),
  ),
  secrets: z.array(
    z.object({ kind: z.enum(["password", "apiKey", "username"]), hasValue: z.boolean(), updatedAt: z.date() }),
  ),
  id: z.string(),
  name: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
  iconUrl: z.string().nullable(),
  description: z.string().nullable(),
  url: z.string(),
  creatorId: z.string().nullable(),
  authType: z.enum(["none", "bearer", "basic", "apiKeyHeader", "apiKeyQuery"]),
  headerName: z.string().nullable(),
  method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH"]),
  requestBody: z.string().nullable(),
  displayType: z.enum([
    "raw",
    "singleValue",
    "keyValue",
    "table",
    "statGrid",
    "progressBars",
    "statusIndicator",
    "countGrid",
    "actionButton",
    "customJsx",
  ]),
});

export const exportOutput = z.object({
  $schema: z.literal("homarr-custom-widget-v2"),
  name: z.string(),
  description: z.string().nullable(),
  iconUrl: z.string().nullable(),
  url: z.string(),
  authType: z.enum(["none", "bearer", "basic", "apiKeyHeader", "apiKeyQuery"]),
  headerName: z.string().nullable(),
  method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH"]),
  requestBody: z.string().nullable(),
  displayType: z.enum([
    "raw",
    "singleValue",
    "keyValue",
    "table",
    "statGrid",
    "progressBars",
    "statusIndicator",
    "countGrid",
    "actionButton",
    "customJsx",
  ]),
  displayConfig: z.record(
    z.string(),
    anyValue("Each display type has its own settings; get_custom_widget_schema describes them."),
  ),
});

export const previewOutput = z.union([
  z.object({
    success: z.literal(false),
    error: z.string(),
    responseInfo: z.object({ status: z.number(), statusText: z.string() }),
    rawResponse: z.string(),
    displayData: z.undefined().optional(),
  }),
  z.object({
    success: z.literal(true),
    responseInfo: z.object({ status: z.number(), statusText: z.string() }),
    rawResponse: z.string(),
    displayData: anyValue("What the address answers, after the display settings."),
    error: z.undefined().optional(),
  }),
  z.object({
    success: z.literal(false),
    error: z.string(),
    responseInfo: z.null(),
    rawResponse: z.null(),
    displayData: z.undefined().optional(),
  }),
]);

export const executeOutput = z.union([
  z.object({
    success: z.literal(false),
    error: z.string(),
    responseInfo: z.object({ status: z.number(), statusText: z.string() }),
  }),
  z.object({
    success: z.literal(true),
    responseInfo: z.object({ status: z.number(), statusText: z.string() }),
    error: z.undefined().optional(),
  }),
  z.object({ success: z.literal(false), error: z.string(), responseInfo: z.null() }),
]);
