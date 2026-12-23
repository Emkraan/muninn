import { getIntegrationKindsByCategory } from "@homarr/definitions";
import {
  firewallCpuRequestHandler,
  firewallInterfacesRequestHandler,
  firewallMemoryRequestHandler,
  firewallVersionRequestHandler,
} from "@homarr/request-handler/firewall";

import { createManyIntegrationMiddleware } from "../../middlewares/integration";
import { documentedOutput } from "../../documented-output";
import {
  firewallCpuOutput,
  firewallInterfacesOutput,
  firewallMemoryOutput,
  firewallVersionOutput,
} from "../../output-schemas/widgets/firewall";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";

const firewallProcedure = publicProcedure.concat(
  createManyIntegrationMiddleware("query", ...getIntegrationKindsByCategory("firewall")),
);

const access = "Use access to each integration named, or a board you can see that shows it.";

const queryFirewallsAsync = async <TIntegration extends { id: string; name: string; kind: "opnsense" }, TData>(
  integrations: TIntegration[],
  requestHandler: {
    // The handlers take their own integration and input types; only what they return matters here.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    handler: (integration: any, input: any) => { getDataAsync: () => Promise<{ data: TData; timestamp: Date }> };
  },
) =>
  await settleIntegrationQueries(integrations, async (integration) => {
    const { data, timestamp } = await requestHandler.handler(integration, {}).getDataAsync();
    return {
      integration: { id: integration.id, name: integration.name, kind: integration.kind, updatedAt: timestamp },
      summary: data,
    };
  });

export const firewallRouter = createTRPCRouter({
  getFirewallCpuStatus: firewallProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/firewall/cpu",
        operationId: "get_firewall_cpu",
        summary: "Show the processor load of firewalls.",
        tags: ["widgets"],
        protect: true,
      },
      access,
    })
    .output(documentedOutput(firewallCpuOutput))
    .query(async ({ ctx }) => await queryFirewallsAsync(ctx.integrations, firewallCpuRequestHandler)),
  getFirewallInterfacesStatus: firewallProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/firewall/interfaces",
        operationId: "get_firewall_interfaces",
        summary: "Show the traffic on firewall interfaces.",
        tags: ["widgets"],
        protect: true,
      },
      access,
    })
    .output(documentedOutput(firewallInterfacesOutput))
    .query(async ({ ctx }) => await queryFirewallsAsync(ctx.integrations, firewallInterfacesRequestHandler)),
  getFirewallVersionStatus: firewallProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/firewall/version",
        operationId: "get_firewall_version",
        summary: "Show the software version of firewalls.",
        tags: ["widgets"],
        protect: true,
      },
      access,
    })
    .output(documentedOutput(firewallVersionOutput))
    .query(async ({ ctx }) => await queryFirewallsAsync(ctx.integrations, firewallVersionRequestHandler)),
  getFirewallMemoryStatus: firewallProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/firewall/memory",
        operationId: "get_firewall_memory",
        summary: "Show the memory use of firewalls.",
        tags: ["widgets"],
        protect: true,
      },
      access,
    })
    .output(documentedOutput(firewallMemoryOutput))
    .query(async ({ ctx }) => await queryFirewallsAsync(ctx.integrations, firewallMemoryRequestHandler)),
});
