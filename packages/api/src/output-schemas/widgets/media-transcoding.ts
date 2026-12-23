import { z } from "zod/v4";

export const mediaTranscodingGetDataAsyncOutput = z.object({
  integrationId: z.string(),
  data: z.object({
    queue: z.object({
      array: z.array(
        z.object({
          id: z.string(),
          healthCheck: z.string(),
          transcode: z.string(),
          filePath: z.string(),
          fileSize: z.number(),
          container: z.string(),
          codec: z.string(),
          resolution: z.string(),
          type: z.enum(["transcode", "health-check"]),
        }),
      ),
      totalCount: z.number(),
      startIndex: z.number(),
      endIndex: z.number(),
    }),
    workers: z.array(
      z.object({
        id: z.string(),
        filePath: z.string(),
        fps: z.number(),
        percentage: z.number(),
        ETA: z.string(),
        jobType: z.string(),
        status: z.string(),
        step: z.string(),
        originalSize: z.number(),
        estimatedSize: z.number().nullable(),
        outputSize: z.number().nullable(),
      }),
    ),
    statistics: z.object({
      libraryName: z.string(),
      totalFileCount: z.number(),
      totalTranscodeCount: z.number(),
      totalHealthCheckCount: z.number(),
      failedTranscodeCount: z.number(),
      failedHealthCheckCount: z.number(),
      stagedTranscodeCount: z.number(),
      stagedHealthCheckCount: z.number(),
      totalSavedSpace: z.number(),
      transcodeStatus: z.array(z.object({ name: z.string(), value: z.number() })),
      healthCheckStatus: z.array(z.object({ name: z.string(), value: z.number() })),
      videoCodecs: z.array(z.object({ name: z.string(), value: z.number() })),
      videoContainers: z.array(z.object({ name: z.string(), value: z.number() })),
      videoResolutions: z.array(z.object({ name: z.string(), value: z.number() })),
      audioCodecs: z.array(z.object({ name: z.string(), value: z.number() })),
      audioContainers: z.array(z.object({ name: z.string(), value: z.number() })),
    }),
  }),
});
