import { z } from "zod/v4";

import { oidcProviderTypes } from "@homarr/definitions";

export const allOutput = z.array(
  z.object({
    hasClientSecret: z.boolean(),
    clientSecret: z.string(),
    key: z.string(),
    id: z.string(),
    displayName: z.string(),
    providerType: z.enum(oidcProviderTypes),
    enabled: z.boolean(),
    showOnLogin: z.boolean(),
    isDefault: z.boolean(),
    clientId: z.string(),
    issuer: z.string().nullable(),
    discoveryUrl: z.string().nullable(),
    tenant: z.string().nullable(),
    authorizationUrl: z.string().nullable(),
    tokenUrl: z.string().nullable(),
    userinfoUrl: z.string().nullable(),
    scopes: z.string().nullable(),
    tokenEndpointAuthMethod: z.string(),
    allowDangerousEmailAccountLinking: z.boolean(),
    forceUserinfo: z.boolean(),
    nameClaim: z.string().nullable(),
    emailClaim: z.string().nullable(),
    pictureClaim: z.string().nullable(),
    usernameClaim: z.string().nullable(),
    groupsClaim: z.string().nullable(),
    allowedGroups: z.string().nullable(),
    groupsLocalManagement: z.boolean(),
    createdAt: z.date(),
    updatedAt: z.date(),
  }),
);

export const verifyOutput = z.object({
  ok: z.boolean(),
  message: z.string(),
  checks: z.array(z.object({ name: z.string(), ok: z.boolean() })),
});
