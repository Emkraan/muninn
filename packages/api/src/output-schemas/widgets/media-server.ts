import { z } from "zod/v4";

export const mediaServerGetCurrentStreamsOutput = z.array(
  z.object({
    integrationId: z.string(),
    integrationKind: z.enum(["jellyfin", "emby", "plex", "mock"]),
    sessions: z.array(
      z.object({
        sessionId: z.string(),
        sessionName: z.string(),
        user: z.object({ userId: z.string(), username: z.string(), profilePictureUrl: z.string().nullable() }),
        currentlyPlaying: z
          .object({
            type: z.enum(["video", "tv", "movie", "audio"]),
            name: z.string(),
            seasonName: z.string().optional(),
            episodeName: z.string().nullable().optional(),
            albumName: z.string().nullable().optional(),
            episodeCount: z.number().nullable().optional(),
            playback: z.object({
              state: z.enum(["paused", "playing", "buffering"]).nullable(),
              positionMs: z.number().nullable(),
              durationMs: z.number().nullable(),
            }),
            location: z.enum(["lan", "wan"]).nullable(),
            metadata: z
              .object({
                video: z.object({
                  resolution: z.object({ width: z.number(), height: z.number() }).nullable(),
                  frameRate: z.number().nullable(),
                }),
                audio: z.object({ channelCount: z.number().nullable(), codec: z.string().nullable() }),
                transcoding: z.object({
                  container: z.string().nullable(),
                  resolution: z.object({ width: z.number(), height: z.number() }).nullable(),
                  target: z.object({ audioCodec: z.string().nullable(), videoCodec: z.string().nullable() }),
                }),
              })
              .nullable(),
          })
          .nullable(),
      }),
    ),
  }),
);
