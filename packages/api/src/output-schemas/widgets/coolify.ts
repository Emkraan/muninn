import { z } from "zod/v4";

export const coolifyGetInstancesInfoOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    instanceInfo: z.object({
      version: z.string(),
      applications: z.array(
        z.object({
          projectName: z.string().optional(),
          projectUuid: z.string().optional(),
          environmentName: z.string().optional(),
          environmentUuid: z.string().optional(),
          uuid: z.string(),
          name: z.string(),
          id: z.number().nullable().optional(),
          status: z.string().nullable().optional(),
          fqdn: z.string().nullable().optional(),
          environment_id: z.number().nullable().optional(),
          server_id: z.number().nullable().optional(),
          destination_id: z.number().nullable().optional(),
          updated_at: z.string().nullable().optional(),
          last_online_at: z.string().nullable().optional(),
        }),
      ),
      services: z.array(
        z.object({
          projectName: z.string().optional(),
          projectUuid: z.string().optional(),
          environmentName: z.string().optional(),
          environmentUuid: z.string().optional(),
          uuid: z.string(),
          name: z.string(),
          id: z.number().nullable().optional(),
          status: z.string().nullable().optional(),
          fqdn: z.string().nullable().optional(),
          environment_id: z.number().nullable().optional(),
          server_id: z.number().nullable().optional(),
          destination_id: z.number().nullable().optional(),
          updated_at: z.string().nullable().optional(),
          applications: z
            .array(
              z.object({
                uuid: z.string(),
                name: z.string(),
                id: z.number().nullable().optional(),
                fqdn: z.string().nullable().optional(),
                status: z.string().nullable().optional(),
              }),
            )
            .nullable()
            .optional(),
        }),
      ),
      servers: z.array(
        z.object({
          uuid: z.string(),
          name: z.string(),
          id: z.number().nullable().optional(),
          ip: z.string().nullable().optional(),
          is_reachable: z.boolean().nullable().optional(),
          is_usable: z.boolean().nullable().optional(),
          settings: z
            .object({
              server_id: z.number().nullable().optional(),
              is_build_server: z.boolean().nullable().optional(),
              is_reachable: z.boolean().nullable().optional(),
              is_usable: z.boolean().nullable().optional(),
            })
            .nullable()
            .optional(),
        }),
      ),
    }),
    updatedAt: z.date(),
  }),
);
