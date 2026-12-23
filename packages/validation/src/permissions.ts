import { z } from "zod/v4";

export const createSavePermissionsSchema = <const TPermissionSchema extends z.core.$ZodEnum>(
  permissionSchema: TPermissionSchema,
) => {
  return z.object({
    entityId: z.string().describe("The id of the app, board, integration or other thing the permissions are for."),
    permissions: z.array(
      z.object({
        principalId: z.string().describe("The id of the user or group, depending on the operation."),
        permission: permissionSchema,
      }),
    ),
  });
};
