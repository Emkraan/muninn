import { z } from "zod/v4";

export const tracearrGetDashboardOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationName: z.string(),
    integrationUrl: z.string(),
    dashboard: z.object({
      stats: z.object({
        activeStreams: z.number(),
        totalUsers: z.number(),
        totalSessions: z.number(),
        recentViolations: z.number(),
        timestamp: z.string(),
      }),
      streams: z.object({
        data: z.array(
          z.object({
            id: z.string(),
            serverId: z.string(),
            serverName: z.string(),
            username: z.string(),
            userThumb: z.string().nullable(),
            userAvatarUrl: z.string().nullable(),
            mediaTitle: z.string(),
            mediaType: z.enum(["unknown", "movie", "episode", "track", "live", "photo"]),
            showTitle: z.string().nullable(),
            seasonNumber: z.number().nullable(),
            episodeNumber: z.number().nullable(),
            year: z.number().nullable(),
            thumbPath: z.string().nullable(),
            posterUrl: z.string().nullable(),
            durationMs: z.number().nullable(),
            state: z.enum(["paused", "playing", "stopped"]),
            progressMs: z.number(),
            startedAt: z.string(),
            isTranscode: z.boolean().nullable(),
            videoDecision: z.enum(["transcode", "directplay", "copy"]).nullable(),
            audioDecision: z.enum(["transcode", "directplay", "copy"]).nullable(),
            bitrate: z.number().nullable(),
            sourceVideoCodec: z.string().nullable(),
            sourceAudioCodec: z.string().nullable(),
            sourceAudioChannels: z.number().nullable(),
            sourceVideoWidth: z.number().nullable(),
            sourceVideoHeight: z.number().nullable(),
            sourceVideoDetails: z
              .object({
                bitrate: z.number().optional(),
                framerate: z.string().optional(),
                dynamicRange: z.string().optional(),
                aspectRatio: z.number().optional(),
                profile: z.string().optional(),
                level: z.string().optional(),
                colorSpace: z.string().optional(),
                colorDepth: z.number().optional(),
              })
              .nullable(),
            sourceAudioDetails: z
              .object({
                bitrate: z.number().optional(),
                channelLayout: z.string().optional(),
                language: z.string().optional(),
                sampleRate: z.number().optional(),
              })
              .nullable(),
            streamVideoCodec: z.string().nullable(),
            streamAudioCodec: z.string().nullable(),
            streamVideoDetails: z
              .object({
                bitrate: z.number().optional(),
                width: z.number().optional(),
                height: z.number().optional(),
                framerate: z.string().optional(),
                dynamicRange: z.string().optional(),
              })
              .nullable(),
            streamAudioDetails: z
              .object({
                bitrate: z.number().optional(),
                channels: z.number().optional(),
                language: z.string().optional(),
              })
              .nullable(),
            transcodeInfo: z
              .object({
                containerDecision: z.enum(["transcode", "directplay", "copy"]),
                sourceContainer: z.string().optional(),
                streamContainer: z.string().optional(),
                hwRequested: z.boolean().optional(),
                hwDecoding: z.string().optional(),
                hwEncoding: z.string().optional(),
                speed: z.number().optional(),
                throttled: z.boolean().optional(),
                reasons: z.array(z.string()).optional(),
              })
              .nullable(),
            subtitleInfo: z
              .object({
                decision: z.string().optional(),
                codec: z.string().optional(),
                language: z.string().optional(),
                forced: z.boolean().optional(),
              })
              .nullable(),
            resolution: z.string().nullable(),
            sourceVideoCodecDisplay: z.string().nullable(),
            sourceAudioCodecDisplay: z.string().nullable(),
            audioChannelsDisplay: z.string().nullable(),
            streamVideoCodecDisplay: z.string().nullable(),
            streamAudioCodecDisplay: z.string().nullable(),
            device: z.string().nullable(),
            player: z.string().nullable(),
            product: z.string().nullable(),
            platform: z.string().nullable(),
          }),
        ),
        summary: z.object({
          total: z.number(),
          transcodes: z.number(),
          directStreams: z.number(),
          directPlays: z.number(),
          totalBitrate: z.string(),
          byServer: z.array(
            z.object({
              serverId: z.string(),
              serverName: z.string(),
              total: z.number(),
              transcodes: z.number(),
              directStreams: z.number(),
              directPlays: z.number(),
              totalBitrate: z.string(),
            }),
          ),
        }),
      }),
      violations: z
        .object({
          data: z.array(
            z.object({
              id: z.string(),
              serverId: z.string(),
              serverName: z.string(),
              severity: z.enum(["low", "medium", "high"]),
              acknowledged: z.boolean(),
              data: z.record(z.string(), z.string()),
              createdAt: z.string(),
              rule: z.object({ id: z.string(), type: z.string(), name: z.string() }),
              user: z.object({
                id: z.string(),
                username: z.string(),
                thumbUrl: z.string().nullable(),
                avatarUrl: z.string().nullable(),
              }),
            }),
          ),
          meta: z.object({ total: z.number(), page: z.number(), pageSize: z.number() }),
        })
        .nullable(),
      recentActivity: z
        .object({
          data: z.array(
            z.object({
              id: z.string(),
              serverId: z.string(),
              serverName: z.string(),
              state: z.enum(["paused", "playing", "stopped"]),
              mediaType: z.enum(["unknown", "movie", "episode", "track", "live", "photo"]),
              mediaTitle: z.string(),
              showTitle: z.string().nullable(),
              seasonNumber: z.number().nullable(),
              episodeNumber: z.number().nullable(),
              year: z.number().nullable(),
              thumbPath: z.string().nullable(),
              posterUrl: z.string().nullable(),
              durationMs: z.number(),
              progressMs: z.number(),
              totalDurationMs: z.number(),
              startedAt: z.string(),
              stoppedAt: z.string().nullable(),
              watched: z.boolean(),
              segmentCount: z.number(),
              device: z.string().nullable(),
              player: z.string().nullable(),
              product: z.string().nullable(),
              platform: z.string().nullable(),
              isTranscode: z.boolean(),
              videoDecision: z.enum(["transcode", "directplay", "copy"]).nullable(),
              audioDecision: z.enum(["transcode", "directplay", "copy"]).nullable(),
              bitrate: z.number().nullable(),
              resolution: z.string().nullable(),
              user: z.object({
                id: z.string(),
                username: z.string(),
                thumbUrl: z.string().nullable(),
                avatarUrl: z.string().nullable(),
              }),
            }),
          ),
          meta: z.object({ total: z.number(), page: z.number(), pageSize: z.number() }),
        })
        .nullable(),
    }),
    updatedAt: z.date(),
  }),
);
