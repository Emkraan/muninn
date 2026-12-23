import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import { createId } from "@homarr/common";
import type { Database, InferInsertModel } from "@homarr/db";
import { and, desc, eq, likeInsensitive } from "@homarr/db";
import { iconRepositories, icons, medias } from "@homarr/db/schema";
import { createLocalImageUrl, LOCAL_ICON_REPOSITORY_SLUG, mapMediaToIcon } from "@homarr/icons/local";
import { byIdSchema, paginatedSchema } from "@homarr/validation/common";
import { mediaCreateSchema, mediaUploadSchema } from "@homarr/validation/media";

import { createTRPCRouter, permissionRequiredProcedure, protectedProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";
import { getPaginatedOutput } from "../../output-schemas/media";

interface NewMedia {
  name: string;
  contentType: string;
  content: Buffer;
}

const insertMediasAsync = async (db: Database, creatorId: string, files: NewMedia[]) => {
  const insertMedias = files.map((file): InferInsertModel<typeof medias> => ({
    id: createId(),
    creatorId,
    content: file.content,
    size: file.content.byteLength,
    contentType: file.contentType,
    name: file.name,
  }));
  await db.insert(medias).values(insertMedias);

  const ids = insertMedias.map((media) => media.id);
  const localIconRepository = await db.query.iconRepositories.findFirst({
    where: eq(iconRepositories.slug, LOCAL_ICON_REPOSITORY_SLUG),
  });
  if (!localIconRepository) return ids;

  await db.insert(icons).values(
    insertMedias.map((media) => {
      const icon = mapMediaToIcon(media);

      return {
        id: createId(),
        checksum: icon.checksum,
        name: icon.fileNameWithExtension,
        url: icon.imageUrl,
        iconRepositoryId: localIconRepository.id,
      };
    }),
  );

  return ids;
};

export const mediaRouter = createTRPCRouter({
  getPaginated: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/medias",
        operationId: "list_media",
        summary: "List uploaded pictures, one page at a time.",
        tags: ["media"],
        protect: true,
      },
    })
    .input(
      paginatedSchema.extend({
        includeFromAllUsers: z.boolean().default(false),
        search: z.string().trim().default(""),
      }),
    )
    .output(documentedOutput(getPaginatedOutput))
    .query(async ({ ctx, input }) => {
      const includeFromAllUsers = ctx.session.user.permissions.includes("media-view-all") && input.includeFromAllUsers;

      const where = and(
        input.search.length >= 1 ? likeInsensitive(medias.name, input.search) : undefined,
        includeFromAllUsers ? undefined : eq(medias.creatorId, ctx.session.user.id),
      );
      const dbMedias = await ctx.db.query.medias.findMany({
        where,
        orderBy: desc(medias.createdAt),
        limit: input.pageSize,
        offset: (input.page - 1) * input.pageSize,
        columns: {
          content: false,
        },
        with: {
          creator: {
            columns: {
              id: true,
              name: true,
              image: true,
              email: true,
            },
          },
        },
      });

      const totalCount = await ctx.db.$count(medias, where);

      return {
        items: dbMedias,
        totalCount,
      };
    }),
  uploadMedia: permissionRequiredProcedure
    .requiresPermission("media-upload")
    .input(mediaUploadSchema)
    .mutation(async ({ ctx, input }) => {
      const files = await Promise.all(
        input.files.map(async (file) => ({
          name: file.name,
          contentType: file.type,
          content: Buffer.from(await file.arrayBuffer()),
        })),
      );

      return await insertMediasAsync(ctx.db, ctx.session.user.id, files);
    }),
  createMedia: permissionRequiredProcedure
    .requiresPermission("media-upload")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/medias",
        operationId: "create_media",
        summary: "Upload a picture and return its id.",
        tags: ["media"],
        protect: true,
      },
    })
    .input(mediaCreateSchema)
    .output(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const ids = await insertMediasAsync(ctx.db, ctx.session.user.id, [
        { name: input.fileName, contentType: input.contentType, content: Buffer.from(input.contentBase64, "base64") },
      ]);

      // One file in, one id out
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      return { id: ids[0]! };
    }),
  deleteMedia: protectedProcedure
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/medias/{id}",
        operationId: "delete_media",
        summary: "Delete an uploaded picture.",
        tags: ["media"],
        protect: true,
      },
      access: "Your own upload, or media-full-all for another person's.",
      confirm: "Delete this picture everywhere it is shown?",
    })
    .input(byIdSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      const dbMedia = await ctx.db.query.medias.findFirst({
        where: eq(medias.id, input.id),
        columns: {
          id: true,
          creatorId: true,
        },
      });

      if (!dbMedia) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Media not found",
        });
      }

      // Only allow users with media-full-all permission and the creator of the media to delete it
      if (!ctx.session.user.permissions.includes("media-full-all") && ctx.session.user.id !== dbMedia.creatorId) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You don't have permission to delete this media",
        });
      }

      await ctx.db.delete(medias).where(eq(medias.id, input.id));
      await ctx.db.delete(icons).where(eq(icons.url, createLocalImageUrl(input.id)));
    }),
});
