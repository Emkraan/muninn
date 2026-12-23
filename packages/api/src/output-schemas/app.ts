import { z } from "zod/v4";

import { appPermissions, groupPermissionKeys } from "@homarr/definitions";

export const getAppPermissionsOutput = z.object({
  inherited: z.array(
    z.object({ permission: z.enum(groupPermissionKeys), group: z.object({ id: z.string(), name: z.string() }) }),
  ),
  users: z.array(
    z.object({
      user: z.object({
        id: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        image: z.string().nullable(),
      }),
      permission: z.enum(appPermissions),
    }),
  ),
  groups: z.array(
    z.object({ group: z.object({ id: z.string(), name: z.string() }), permission: z.enum(appPermissions) }),
  ),
});
