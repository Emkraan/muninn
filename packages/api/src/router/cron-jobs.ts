import { observable } from "@trpc/server/observable";
import z from "zod/v4";

import { createLogger } from "@homarr/core/infrastructure/logs";
import type { TaskStatus } from "@homarr/cron-job-status";
import { createCronJobStatusChannel } from "@homarr/cron-job-status";
import { jobGroup } from "@homarr/cron-jobs";
import { JobManager } from "@homarr/cron-jobs/job-manager";

import { documentedOutput } from "../documented-output";
import { createTRPCRouter, permissionRequiredProcedure } from "../trpc";
import { getJobsOutput } from "../output-schemas/cron-jobs";

const jobGroupKeys = jobGroup.getKeys();
const jobNameSchema = z.enum(jobGroup.getKeys());
const byJobNameSchema = z.object({ name: jobNameSchema });

const logger = createLogger({ module: "cronJobsRouter" });

export const cronJobsRouter = createTRPCRouter({
  triggerJob: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/cron-jobs/{name}/trigger",
        operationId: "trigger_cron_job",
        summary: "Run a scheduled job now.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(byJobNameSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await new JobManager(ctx.db, jobGroup).triggerAsync(input.name);
    }),
  startJob: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/cron-jobs/{name}/start",
        operationId: "start_cron_job",
        summary: "Start the timer of a scheduled job until the next restart.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(byJobNameSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await new JobManager(ctx.db, jobGroup).startAsync(input.name);
    }),
  stopJob: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/cron-jobs/{name}/stop",
        operationId: "stop_cron_job",
        summary: "Stop the timer of a scheduled job until the next restart.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(byJobNameSchema)
    .output(documentedOutput(z.void()))
    .mutation(({ input, ctx }) => {
      new JobManager(ctx.db, jobGroup).stop(input.name);
    }),
  updateJobInterval: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/cron-jobs/{name}/interval",
        operationId: "set_cron_job_interval",
        summary: "Change how often a scheduled job runs.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(
      z.object({
        name: jobNameSchema,
        cron: z.string().describe("A cron expression, for example */5 * * * *."),
      }),
    )
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await new JobManager(ctx.db, jobGroup).updateIntervalAsync(input.name, input.cron);
    }),
  disableJob: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/cron-jobs/{name}/disable",
        operationId: "disable_cron_job",
        summary: "Turn a scheduled job off.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(byJobNameSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await new JobManager(ctx.db, jobGroup).disableAsync(input.name);
    }),
  enableJob: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/cron-jobs/{name}/enable",
        operationId: "enable_cron_job",
        summary: "Turn a scheduled job on.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .input(byJobNameSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await new JobManager(ctx.db, jobGroup).enableAsync(input.name);
    }),
  getJobs: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/cron-jobs",
        operationId: "list_cron_jobs",
        summary: "List the scheduled jobs and when they run.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .output(documentedOutput(getJobsOutput))
    .query(async ({ ctx }) => {
      return await new JobManager(ctx.db, jobGroup).getAllAsync();
    }),
  getJobStatuses: permissionRequiredProcedure
    .requiresPermission("other-manage-tasks")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/cron-jobs/statuses",
        operationId: "list_cron_job_statuses",
        summary: "Show when each scheduled job last ran and how it ended.",
        tags: ["cronJobs"],
        protect: true,
      },
    })
    .output(
      documentedOutput(
        z.array(
          z.object({
            name: z.string(),
            status: z.enum(["running", "idle"]),
            lastExecutionTimestamp: z.string(),
            lastExecutionStatus: z.enum(["success", "error"]).nullable(),
          }),
        ),
      ),
    )
    .query(async () => {
      const statuses = await Promise.all(
        jobGroupKeys.map(async (name) => await createCronJobStatusChannel(name).getLastDataAsync()),
      );
      // A job that has not run since the cache was last emptied has no status.
      return statuses.filter((status) => status !== null);
    }),
  subscribeToStatusUpdates: permissionRequiredProcedure.requiresPermission("other-manage-tasks").subscription(() => {
    return observable<TaskStatus>((emit) => {
      const unsubscribes: (() => void)[] = [];

      for (const name of jobGroupKeys) {
        const channel = createCronJobStatusChannel(name);
        const unsubscribe = channel.subscribe((data) => {
          emit.next(data);
        });
        unsubscribes.push(unsubscribe);
      }

      logger.info("A tRPC client has connected to the cron job status updates procedure");

      return () => {
        unsubscribes.forEach((unsubscribe) => {
          unsubscribe();
        });
      };
    });
  }),
});
