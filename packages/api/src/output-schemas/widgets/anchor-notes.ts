import { z } from "zod/v4";

export const anchorNotesListNotesOutput = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    updatedAt: z.string(),
    isPinned: z.boolean(),
    tagIds: z.array(z.string()),
    permission: z.enum(["owner", "viewer", "editor"]),
  }),
);

export const anchorNotesGetNoteOutput = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.string(),
  isPinned: z.boolean(),
  tagIds: z.array(z.string()),
  permission: z.enum(["owner", "viewer", "editor"]),
  createdAt: z.string(),
  isArchived: z.boolean(),
  userId: z.string(),
  content: z.string().nullable().optional(),
  background: z.string().nullable().optional(),
});

export const anchorNotesUpdateNoteOutput = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.string(),
  isPinned: z.boolean(),
  tagIds: z.array(z.string()),
  permission: z.enum(["owner", "viewer", "editor"]),
  createdAt: z.string(),
  isArchived: z.boolean(),
  userId: z.string(),
  content: z.string().nullable().optional(),
  background: z.string().nullable().optional(),
});
