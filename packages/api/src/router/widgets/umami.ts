import { z } from "zod/v4";

import { createLogger } from "@homarr/core/infrastructure/logs";
import { ErrorWithMetadata } from "@homarr/core/infrastructure/logs/error";
import { createIntegrationAsync } from "@homarr/integrations";
import {
  umamiActiveVisitorsRequestHandler,
  umamiEventNamesRequestHandler,
  umamiMultiEventRequestHandler,
  umamiRequestHandler,
  umamiTopPagesRequestHandler,
  umamiTopReferrersRequestHandler,
} from "@homarr/request-handler/umami";

import { createManyIntegrationMiddleware, createOneIntegrationMiddleware } from "../../middlewares/integration";
import { settleIntegrationQueries } from "../../settle-integrations";
import { createTRPCRouter, publicProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import {
  umamiGetWebsitesOutput,
  umamiGetVisitorStatsOutput,
  umamiGetMultiEventTimeSeriesOutput,
} from "../../output-schemas/widgets/umami";

const logger = createLogger({ module: "umami-router" });

const timeFrameSchema = z.string().describe("today, 24h, 7d, 30d, month or lastMonth. Anything else means 24h.");

export const umamiRouter = createTRPCRouter({
  getWebsites: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/websites",
        operationId: "list_umami_websites",
        summary: "List the websites Umami counts visits for.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(umamiGetWebsitesOutput))
    .query(async ({ ctx }) => {
      try {
        const instance = await createIntegrationAsync(ctx.integration);
        return await instance.getWebsitesAsync();
      } catch (error) {
        logger.warn(new Error("Failed to load websites", { cause: error }));
        return [];
      }
    }),

  getVisitorStats: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/visitor-stats",
        operationId: "get_umami_visitor_stats",
        summary: "Show visits to one website over time.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to each integration named, or a board you can see that shows it.",
    })
    .input(
      z.object({
        websiteId: z.string(),
        timeFrame: timeFrameSchema,
        eventName: z.string().optional(),
      }),
    )
    .concat(createManyIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(umamiGetVisitorStatsOutput))
    .query(async ({ ctx, input }) => {
      return await settleIntegrationQueries(ctx.integrations, async (integration) => {
        const innerHandler = umamiRequestHandler.handler(integration, {
          websiteId: input.websiteId,
          timeFrame: input.timeFrame,
          eventName: input.eventName,
        });
        const { data, timestamp } = await innerHandler.getDataAsync();

        return {
          integrationId: integration.id,
          integrationName: integration.name,
          integrationUrl: integration.url,
          visitorStats: data,
          updatedAt: timestamp,
        };
      });
    }),

  getEventNames: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/event-names",
        operationId: "list_umami_event_names",
        summary: "List the event names one website reports.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .input(z.object({ websiteId: z.string() }))
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(z.array(z.string())))
    .query(async ({ ctx, input }) => {
      try {
        const innerHandler = umamiEventNamesRequestHandler.handler(ctx.integration, { websiteId: input.websiteId });
        const { data } = await innerHandler.getDataAsync();
        return data;
      } catch (error) {
        logger.warn(
          new ErrorWithMetadata("Failed to load event names", { websiteId: input.websiteId }, { cause: error }),
        );
        return [];
      }
    }),

  getTopPages: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/top-pages",
        operationId: "list_umami_top_pages",
        summary: "List the most visited pages of one website.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .input(
      z.object({
        websiteId: z.string(),
        timeFrame: timeFrameSchema,
        limit: z.number().int().min(1).max(500),
      }),
    )
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(z.array(z.object({ x: z.string(), y: z.number() }))))
    .query(async ({ ctx, input }) => {
      try {
        const innerHandler = umamiTopPagesRequestHandler.handler(ctx.integration, {
          websiteId: input.websiteId,
          timeFrame: input.timeFrame,
          limit: input.limit,
        });
        const { data } = await innerHandler.getDataAsync();
        return data;
      } catch (error) {
        logger.warn(
          new ErrorWithMetadata(
            "Failed to load top pages",
            { websiteId: input.websiteId, timeFrame: input.timeFrame, limit: input.limit },
            { cause: error },
          ),
        );
        return [];
      }
    }),

  getTopReferrers: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/top-referrers",
        operationId: "list_umami_top_referrers",
        summary: "List where the visitors of one website come from.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .input(
      z.object({
        websiteId: z.string(),
        timeFrame: timeFrameSchema,
        limit: z.number().int().min(1).max(500),
      }),
    )
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(z.array(z.object({ x: z.string(), y: z.number() }))))
    .query(async ({ ctx, input }) => {
      try {
        const innerHandler = umamiTopReferrersRequestHandler.handler(ctx.integration, {
          websiteId: input.websiteId,
          timeFrame: input.timeFrame,
          limit: input.limit,
        });
        const { data } = await innerHandler.getDataAsync();
        return data;
      } catch (error) {
        logger.warn(
          new ErrorWithMetadata(
            "Failed to load top referrers",
            { websiteId: input.websiteId, timeFrame: input.timeFrame, limit: input.limit },
            { cause: error },
          ),
        );
        return [];
      }
    }),

  getMultiEventTimeSeries: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/event-series",
        operationId: "get_umami_event_series",
        summary: "Show how often events happened on one website over time.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .input(
      z.object({
        websiteId: z.string(),
        timeFrame: timeFrameSchema,
        eventNames: z.array(z.string()),
      }),
    )
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(umamiGetMultiEventTimeSeriesOutput))
    .query(async ({ ctx, input }) => {
      try {
        const sortedNames = [...input.eventNames].toSorted();
        const innerHandler = umamiMultiEventRequestHandler.handler(ctx.integration, {
          websiteId: input.websiteId,
          timeFrame: input.timeFrame,
          eventNames: sortedNames,
        });
        const { data } = await innerHandler.getDataAsync();
        return data;
      } catch (error) {
        logger.warn(
          new ErrorWithMetadata(
            "Failed to load multi-event time series",
            { websiteId: input.websiteId, timeFrame: input.timeFrame, eventNames: JSON.stringify(input.eventNames) },
            { cause: error },
          ),
        );
        return [];
      }
    }),

  getActiveVisitors: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/widgets/umami/active-visitors",
        operationId: "get_umami_active_visitors",
        summary: "Count the people on one website now.",
        tags: ["widgets"],
        protect: true,
      },
      access: "Use access to the integration, or a board you can see that shows it.",
    })
    .input(z.object({ websiteId: z.string() }))
    .concat(createOneIntegrationMiddleware("query", "umami"))
    .output(documentedOutput(z.number()))
    .query(async ({ ctx, input }) => {
      try {
        const innerHandler = umamiActiveVisitorsRequestHandler.handler(ctx.integration, {
          websiteId: input.websiteId,
        });
        const { data } = await innerHandler.getDataAsync();
        return data;
      } catch (error) {
        logger.warn(
          new ErrorWithMetadata("Failed to load active visitors", { websiteId: input.websiteId }, { cause: error }),
        );
        return 0;
      }
    }),
});
