import { TRPCError } from "@trpc/server";

import type { KubernetesBaseResource } from "@homarr/definitions";

import { kubernetesMiddleware } from "../../../middlewares/kubernetes";
import { createTRPCRouter, permissionRequiredProcedure } from "../../../trpc";
import { KubernetesClient } from "../kubernetes-client";
import { documentedOutput } from "../../../documented-output";
import { getConfigMapsOutput } from "../../../output-schemas/kubernetes/config-maps";

export const configMapsRouter = createTRPCRouter({
  getConfigMaps: permissionRequiredProcedure
    .requiresPermission("other-manage-kubernetes")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/kubernetes/config-maps",
        operationId: "list_kubernetes_config_maps",
        summary: "List the names of cluster config maps.",
        tags: ["kubernetes"],
        protect: true,
      },
    })
    .concat(kubernetesMiddleware())
    .output(documentedOutput(getConfigMapsOutput))
    .query(async (): Promise<KubernetesBaseResource[]> => {
      const { coreApi } = KubernetesClient.getInstance();

      try {
        const configMaps = await coreApi.listConfigMapForAllNamespaces();

        return configMaps.items.map((configMap) => {
          return {
            name: configMap.metadata?.name ?? "unknown",
            namespace: configMap.metadata?.namespace ?? "unknown",
            creationTimestamp: configMap.metadata?.creationTimestamp,
          };
        });
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "An error occurred while fetching Kubernetes ConfigMaps",
          cause: error,
        });
      }
    }),
});
