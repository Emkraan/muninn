import { TRPCError } from "@trpc/server";
import superjson from "superjson";
import { z } from "zod/v4";

import { createLogger } from "@homarr/core/infrastructure/logs";
import { constructBoardPermissions } from "@homarr/auth/shared";
import { createId } from "@homarr/common";
import type { DeviceType } from "@homarr/common/server";
import type { Session } from "@homarr/auth";
import type { Database, InferInsertModel, InferSelectModel, SQL } from "@homarr/db";
import {
  and,
  asc,
  eq,
  handleTransactionsAsync,
  inArray,
  isNull,
  isPostgresql,
  likeInsensitive,
  not,
  or,
  sql,
} from "@homarr/db";
import { createDbInsertCollectionWithoutTransaction } from "@homarr/db/collection";
import { getServerSettingByKeyAsync } from "@homarr/db/queries";
import {
  boardGroupPermissions,
  boards,
  boardUserPermissions,
  groupMembers,
  groupPermissions,
  groups,
  integrationGroupPermissions,
  integrationItems,
  integrationUserPermissions,
  integrations,
  itemLayouts,
  items,
  layouts,
  sectionCollapseStates,
  sectionLayouts,
  sections,
  users,
} from "@homarr/db/schema";
import type { WidgetKind } from "@homarr/definitions";
import {
  emptySuperJSON,
  everyoneGroup,
  getPermissionsWithChildren,
  getPermissionsWithParents,
  widgetDefaultSizes,
  widgetKinds,
} from "@homarr/definitions";
import { importOldmarrAsync } from "@homarr/old-import";
import { importJsonFileSchema, oldmarrImportConfigurationSchema } from "@homarr/old-import/shared";
import { oldmarrConfigSchema } from "@homarr/old-schema";
import { anyValue, widgetOptionsRecordSchema } from "@homarr/validation/any-value";
import {
  addItemToBoardSchema,
  boardByNameSchema,
  boardChangeVisibilitySchema,
  boardCreateSchema,
  boardDuplicateSchema,
  boardRenameSchema,
  boardSaveLayoutsSchema,
  boardSavePartialSettingsSchema,
  boardSavePermissionsSchema,
  boardSaveSchema,
  boardSummarySchema,
} from "@homarr/validation/board";
import { byIdSchema } from "@homarr/validation/common";
import { zodUnionFromArray } from "@homarr/validation/enums";
import type { BoardItemAdvancedOptions } from "@homarr/validation/shared";
import { sectionSchema, sharedItemSchema } from "@homarr/validation/shared";

import { createTRPCRouter, permissionRequiredProcedure, protectedProcedure, publicProcedure } from "../trpc";
import { throwIfActionForbiddenAsync } from "./board/board-access";
import { generateResponsiveGridFor } from "./board/grid-algorithm";
import { IntegrationAccessControl } from "./integration/integration-access-control";
import { documentedOutput } from "../documented-output";
import {
  getPublicBoardsOutput,
  getBoardsForGroupOutput,
  searchOutput,
  getHomeBoardOutput,
  getBoardByNameOutput,
  getBoardPermissionsOutput,
} from "../output-schemas/board";

// ---- Board-as-code output shapes + REST metadata (shared by GET / PUT / layouts) ----
// Defined above the router so the REST procedures can reference them; parseItem
// (below) reuses outputItemSchema.
const forKind = <T extends WidgetKind>(kind: T) =>
  z.object({ kind: z.literal(kind), options: widgetOptionsRecordSchema });

// A board item as returned to clients: a per-widget-kind union + the shared item
// fields (id, per-layout grid position, integrations, advanced options).
const outputItemSchema = zodUnionFromArray(widgetKinds.map((kind) => forKind(kind))).and(sharedItemSchema);

const boardBreakpointLayoutSchema = z.object({
  id: z.string(),
  name: z.string(),
  columnCount: z.number(),
  breakpoint: z.number(),
});

// The full "board as code" document: board metadata + settings (loose, so every
// board column passes through without enumerating them) + responsive breakpoint
// layouts + sections (category/empty/dynamic) + items with per-layout positions.
// Permission fields use z.string() (not z.enum) so a legacy value can never blank
// the whole response.
const fullBoardOutputSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    // Optimistic-concurrency token. Read it, then pass it back as
    // `expectedVersion` on the next save to detect a concurrent edit (#61).
    version: z.number(),
    isPublic: z.boolean(),
    creatorId: z.string().nullable(),
    creator: z
      .object({
        id: z.string(),
        name: z.string().nullable(),
        image: z.string().nullable(),
        email: z.string().nullable(),
      })
      .nullable(),
    layouts: z.array(boardBreakpointLayoutSchema),
    sections: z.array(sectionSchema),
    items: z.array(outputItemSchema),
    userPermissions: z.array(z.object({ permission: z.string() }).loose()),
    groupPermissions: z.array(z.object({ permission: z.string() }).loose()),
  })
  .loose()
  .meta({ id: "Board" });

// Granular item/section ops (convenience over the whole-board PUT). Each does a
// server-side read-modify-write: fetch the board, change one element, then reuse
// the atomic saveBoard (via an internal caller) so persistence + the `modify`
// gate are never duplicated.
const boardItemRefSchema = z.object({ id: z.string(), itemId: z.string() });
const boardItemUpdateSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  options: widgetOptionsRecordSchema.optional(),
  advancedOptions: sharedItemSchema.shape.advancedOptions.optional(),
  integrationIds: sharedItemSchema.shape.integrationIds.optional(),
  layouts: sharedItemSchema.shape.layouts.optional(),
});
const boardSectionAddSchema = z.object({ id: z.string(), section: sectionSchema });
const boardSectionUpdateSchema = z.object({ id: z.string(), sectionId: z.string(), section: sectionSchema });
const boardSectionRefSchema = z.object({ id: z.string(), sectionId: z.string() });

const getBoardByIdMeta = {
  openapi: {
    method: "GET" as const,
    path: "/api/v1/boards/{id}" as const,
    operationId: "get_board",
    summary: "Show a board with its sections and items.",
    tags: ["boards"],
    protect: true,
  },
  access: "View access to the board, or a public board.",
  mcp: {
    enabled: true,
    description:
      "Get a board's full content by ID: metadata, settings, responsive breakpoint layouts, sections (category/empty/dynamic), and items with their per-layout grid positions (x/y/width/height/section). Read this before customizing a board, then send the modified document back with board_saveBoard.",
  },
};
const saveBoardMeta = {
  openapi: {
    method: "PUT" as const,
    path: "/api/v1/boards/{id}" as const,
    operationId: "save_board",
    summary: "Replace the sections and items of a board.",
    tags: ["boards"],
    protect: true,
  },
  access: "Modify access to the board.",
  confirm: "Replace everything on this board? Sections and items left out are deleted.",
  mcp: {
    enabled: true,
    description:
      "Replace a board's full content (sections + items with per-layout grid positions). The whole board is saved atomically - add, move, or remove elements by sending the desired full state. Read with board_getById first, modify, then send it here. Returns the saved board.",
  },
};
const saveLayoutsMeta = {
  openapi: {
    method: "PATCH" as const,
    path: "/api/v1/boards/{id}/layouts" as const,
    operationId: "set_board_layouts",
    summary: "Replace the screen layouts of a board.",
    tags: ["boards"],
    protect: true,
  },
  access: "Modify access to the board.",
  confirm: "Replace the layouts of this board? Positions in a layout left out are deleted.",
  mcp: {
    enabled: true,
    description:
      "Replace a board's responsive breakpoint layouts (each: id, name, columnCount, breakpoint width). Adding a breakpoint clones item/section positions from the nearest existing one. Returns the saved board.",
  },
};

export const boardRouter = createTRPCRouter({
  exists: permissionRequiredProcedure
    .requiresPermission("board-create")
    .input(z.string())
    .query(async ({ ctx, input: name }) => {
      try {
        await noBoardWithSimilarNameAsync(ctx.db, name);
        return false;
      } catch (error) {
        if (error instanceof TRPCError && error.code === "CONFLICT") {
          return true;
        }
        throw error;
      }
    }),
  getPublicBoards: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/public",
        operationId: "list_public_boards",
        summary: "List the boards anyone can open.",
        tags: ["boards"],
        protect: true,
      },
    })
    .output(documentedOutput(getPublicBoardsOutput))
    .query(async ({ ctx }) => {
      return await ctx.db.query.boards.findMany({
        columns: {
          id: true,
          name: true,
          logoImageUrl: true,
        },
        where: eq(boards.isPublic, true),
      });
    }),
  getBoardsForGroup: permissionRequiredProcedure
    .requiresPermission("admin")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/for-group",
        operationId: "list_boards_for_group",
        summary: "List the boards a group can use as its home board.",
        tags: ["boards"],
        protect: true,
      },
    })
    .input(z.object({ groupId: z.string() }))
    .output(documentedOutput(getBoardsForGroupOutput))
    .query(async ({ ctx, input }) => {
      const dbEveryoneAndCurrentGroup = await ctx.db.query.groups.findMany({
        where: or(eq(groups.name, everyoneGroup), eq(groups.id, input.groupId)),
        with: {
          boardPermissions: true,
          permissions: true,
        },
      });

      const distinctPermissions = new Set(
        dbEveryoneAndCurrentGroup.flatMap((group) => group.permissions.map(({ permission }) => permission)),
      );
      const canViewAllBoards = getPermissionsWithChildren([...distinctPermissions]).includes("board-view-all");

      const boardIds = dbEveryoneAndCurrentGroup.flatMap((group) =>
        group.boardPermissions.map(({ boardId }) => boardId),
      );
      const boardWhere = canViewAllBoards ? undefined : or(eq(boards.isPublic, true), inArray(boards.id, boardIds));

      return await ctx.db.query.boards.findMany({
        columns: {
          id: true,
          name: true,
          logoImageUrl: true,
        },
        where: boardWhere,
      });
    }),
  getAllBoards: publicProcedure
    .input(z.void())
    .output(z.array(boardSummarySchema))
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards",
        operationId: "list_boards",
        summary: "List the boards you can see.",
        tags: ["boards"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "List all boards the current user can access. Returns id, name, logoImageUrl, isPublic, creator, isHome and isMobileHome flags",
      },
    })
    .query(async ({ ctx }) => {
      const userId = ctx.session?.user.id;
      const permissionsOfCurrentUserWhenPresent = await ctx.db.query.boardUserPermissions.findMany({
        where: eq(boardUserPermissions.userId, userId ?? ""),
      });

      const permissionsOfCurrentUserGroupsWhenPresent = await ctx.db.query.groupMembers.findMany({
        where: eq(groupMembers.userId, userId ?? ""),
        with: {
          group: {
            with: {
              boardPermissions: {},
            },
          },
        },
      });
      const boardIds = permissionsOfCurrentUserWhenPresent
        .map((permission) => permission.boardId)
        .concat(
          permissionsOfCurrentUserGroupsWhenPresent
            .map((groupMember) => groupMember.group.boardPermissions.map((permission) => permission.boardId))
            .flat(),
        );

      const currentUserWhenPresent = await ctx.db.query.users.findFirst({
        where: eq(users.id, userId ?? ""),
      });

      const dbBoards = await ctx.db.query.boards.findMany({
        columns: {
          id: true,
          name: true,
          logoImageUrl: true,
          isPublic: true,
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
          userPermissions: {
            where: eq(boardUserPermissions.userId, ctx.session?.user.id ?? ""),
          },
          groupPermissions: {
            where:
              permissionsOfCurrentUserGroupsWhenPresent.length >= 1
                ? inArray(
                    boardGroupPermissions.groupId,
                    permissionsOfCurrentUserGroupsWhenPresent.map((groupMember) => groupMember.groupId),
                  )
                : undefined,
          },
        },
        // Allow viewing all boards if the user has the permission
        where: ctx.session?.user.permissions.includes("board-view-all")
          ? undefined
          : or(
              eq(boards.isPublic, true),
              eq(boards.creatorId, ctx.session?.user.id ?? ""),
              boardIds.length > 0 ? inArray(boards.id, boardIds) : undefined,
            ),
      });
      return dbBoards.map((board) => ({
        ...board,
        isHome: currentUserWhenPresent?.homeBoardId === board.id,
        isMobileHome: currentUserWhenPresent?.mobileHomeBoardId === board.id,
      }));
    }),
  search: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/search",
        operationId: "search_boards",
        summary: "Find boards by name.",
        tags: ["boards"],
        protect: true,
      },
    })
    .input(z.object({ query: z.string(), limit: z.number().min(1).max(100).default(10) }))
    .output(documentedOutput(searchOutput))
    .query(async ({ ctx, input }) => {
      const userId = ctx.session?.user.id;
      const permissionsOfCurrentUserWhenPresent = await ctx.db.query.boardUserPermissions.findMany({
        where: eq(boardUserPermissions.userId, userId ?? ""),
      });

      const permissionsOfCurrentUserGroupsWhenPresent = await ctx.db.query.groupMembers.findMany({
        where: eq(groupMembers.userId, userId ?? ""),
        with: {
          group: {
            with: {
              boardPermissions: {},
            },
          },
        },
      });
      const boardIds = permissionsOfCurrentUserWhenPresent
        .map((permission) => permission.boardId)
        .concat(
          permissionsOfCurrentUserGroupsWhenPresent
            .map((groupMember) => groupMember.group.boardPermissions.map((permission) => permission.boardId))
            .flat(),
        );

      const currentUserWhenPresent = await ctx.db.query.users.findFirst({
        where: eq(users.id, userId ?? ""),
      });

      const foundBoards = await ctx.db.query.boards.findMany({
        where: and(
          likeInsensitive(boards.name, input.query),
          ctx.session?.user.permissions.includes("board-view-all")
            ? undefined
            : or(
                eq(boards.isPublic, true),
                eq(boards.creatorId, ctx.session?.user.id ?? ""),
                inArray(boards.id, boardIds),
              ),
        ),
        limit: input.limit,
        columns: {
          id: true,
          name: true,
          creatorId: true,
          isPublic: true,
          logoImageUrl: true,
        },
        with: {
          userPermissions: {
            where: eq(boardUserPermissions.userId, ctx.session?.user.id ?? ""),
          },
          groupPermissions: {
            where:
              permissionsOfCurrentUserGroupsWhenPresent.length >= 1
                ? inArray(
                    boardGroupPermissions.groupId,
                    permissionsOfCurrentUserGroupsWhenPresent.map((groupMember) => groupMember.groupId),
                  )
                : undefined,
          },
        },
      });

      return foundBoards.map((board) => ({
        id: board.id,
        name: board.name,
        logoImageUrl: board.logoImageUrl,
        permissions: constructBoardPermissions(board, ctx.session),
        isHome: currentUserWhenPresent?.homeBoardId === board.id,
        isMobileHome: currentUserWhenPresent?.mobileHomeBoardId === board.id,
      }));
    }),
  createBoard: permissionRequiredProcedure
    .requiresPermission("board-create")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/boards",
        operationId: "create_board",
        summary: "Create a board.",
        tags: ["boards"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Create a new board with a name, column count (1-24), and isPublic flag. Returns { boardId }. Requires board-create permission",
      },
    })
    .input(boardCreateSchema)
    .output(z.object({ boardId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const boardId = createId();

      const user = await ctx.db.query.users.findFirst({
        where: eq(users.id, ctx.session.user.id),
        columns: {
          homeBoardId: true,
        },
      });

      const createBoardCollection = createDbInsertCollectionWithoutTransaction(["boards", "sections", "layouts"]);

      createBoardCollection.boards.push({
        id: boardId,
        name: input.name,
        isPublic: input.isPublic,
        creatorId: ctx.session.user.id,
      });
      createBoardCollection.sections.push({
        id: createId(),
        kind: "empty",
        xOffset: 0,
        yOffset: 0,
        boardId,
      });
      createBoardCollection.layouts.push({
        id: createId(),
        name: "Base",
        columnCount: input.columnCount,
        breakpoint: 0,
        boardId,
      });

      await createBoardCollection.insertAllAsync(ctx.db);

      if (!user?.homeBoardId) {
        await ctx.db.update(users).set({ homeBoardId: boardId }).where(eq(users.id, ctx.session.user.id));
      }

      return { boardId };
    }),
  duplicateBoard: permissionRequiredProcedure
    .requiresPermission("board-create")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/boards/{id}/duplicate",
        operationId: "duplicate_board",
        summary: "Copy a board under a new name.",
        tags: ["boards"],
        protect: true,
      },
      access: "board-create, and view access to the board.",
      mcp: {
        enabled: true,
        description:
          "Duplicate an existing board into a new board. Requires board-create permission and view permission on the source board. REQUIRED: id (source board ID), name (unique name for the new board). Returns { boardId }",
      },
    })
    .input(boardDuplicateSchema)
    .output(z.object({ boardId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "view");
      await noBoardWithSimilarNameAsync(ctx.db, input.name);

      const board = await ctx.db.query.boards.findFirst({
        where: eq(boards.id, input.id),
        with: {
          layouts: true,
          sections: {
            with: {
              collapseStates: true,
              layouts: true,
            },
          },
          items: {
            with: {
              layouts: true,
              integrations: true,
            },
          },
        },
      });

      if (!board) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Board not found",
        });
      }

      const { sections: boardSections, items: boardItems, layouts: boardLayouts, ...boardProps } = board;

      const newBoardId = createId();

      const layoutsMap = new Map<string, string>(boardLayouts.map((layout) => [layout.id, createId()]));
      const layoutsToInsert = boardLayouts.map((layout) => ({
        ...layout,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        id: layoutsMap.get(layout.id)!,
        boardId: newBoardId,
      }));

      const sectionMap = new Map<string, string>(boardSections.map((section) => [section.id, createId()]));
      const sectionsToInsert: InferInsertModel<typeof sections>[] = boardSections.map(
        ({ collapseStates: _, layouts: _layouts, ...section }) => ({
          ...section,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          id: sectionMap.get(section.id)!,
          boardId: newBoardId,
        }),
      );

      const sectionLayoutsToInsert: InferInsertModel<typeof sectionLayouts>[] = boardSections.flatMap((section) =>
        section.layouts.map((layoutSection): InferInsertModel<typeof sectionLayouts> => ({
          ...layoutSection,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          layoutId: layoutsMap.get(layoutSection.layoutId)!,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          sectionId: sectionMap.get(layoutSection.sectionId)!,
          parentSectionId: layoutSection.parentSectionId
            ? // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
              sectionMap.get(layoutSection.parentSectionId)!
            : layoutSection.parentSectionId,
        })),
      );
      const sectionCollapseStatesToInsert: InferInsertModel<typeof sectionCollapseStates>[] = boardSections.flatMap(
        (section) =>
          section.collapseStates.map((collapseState): InferInsertModel<typeof sectionCollapseStates> => ({
            ...collapseState,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            sectionId: sectionMap.get(collapseState.sectionId)!,
          })),
      );

      const itemMap = new Map<string, string>(boardItems.map((item) => [item.id, createId()]));
      const itemsToInsert: InferInsertModel<typeof items>[] = boardItems.map(
        ({ integrations: _, layouts: _layouts, ...item }) => ({
          ...item,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          id: itemMap.get(item.id)!,
          boardId: newBoardId,
        }),
      );

      const itemLayoutsToInsert: InferInsertModel<typeof itemLayouts>[] = boardItems.flatMap((item) =>
        item.layouts.map((layoutSection): InferInsertModel<typeof itemLayouts> => ({
          ...layoutSection,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          sectionId: sectionMap.get(layoutSection.sectionId)!,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          itemId: itemMap.get(layoutSection.itemId)!,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          layoutId: layoutsMap.get(layoutSection.layoutId)!,
        })),
      );

      // Creates a list with all integration ids the user has access to
      const hasAccessForAll = ctx.session.user.permissions.includes("integration-use-all");
      const integrationIdsWithAccess = hasAccessForAll
        ? []
        : await ctx.db
            .selectDistinct({
              id: integrationGroupPermissions.integrationId,
            })
            .from(integrationGroupPermissions)
            .leftJoin(groupMembers, eq(integrationGroupPermissions.groupId, groupMembers.groupId))
            .where(eq(groupMembers.userId, ctx.session.user.id))
            .union(
              ctx.db
                .selectDistinct({ id: integrationUserPermissions.integrationId })
                .from(integrationUserPermissions)
                .where(eq(integrationUserPermissions.userId, ctx.session.user.id)),
            )
            .then((result) => result.map((row) => row.id));

      const itemIntegrationsToInsert = boardItems.flatMap((item) =>
        item.integrations
          // Restrict integrations to only those the user has access to
          .filter(({ integrationId }) => integrationIdsWithAccess.includes(integrationId) || hasAccessForAll)
          .map((integration) => ({
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            itemId: itemMap.get(item.id)!,
            integrationId: integration.integrationId,
          })),
      );

      await handleTransactionsAsync(ctx.db, {
        async handleAsync(db, schema) {
          await db.transaction(async (transaction) => {
            await transaction.insert(schema.boards).values({
              ...boardProps,
              id: newBoardId,
              name: input.name,
              creatorId: ctx.session.user.id,
            });

            if (layoutsToInsert.length > 0) {
              await transaction.insert(schema.layouts).values(layoutsToInsert);
            }

            if (sectionsToInsert.length > 0) {
              await transaction.insert(schema.sections).values(sectionsToInsert);
            }

            if (sectionLayoutsToInsert.length > 0) {
              await transaction.insert(schema.sectionLayouts).values(sectionLayoutsToInsert);
            }

            if (sectionCollapseStatesToInsert.length > 0) {
              await transaction.insert(schema.sectionCollapseStates).values(sectionCollapseStatesToInsert);
            }

            if (itemsToInsert.length > 0) {
              await transaction.insert(schema.items).values(itemsToInsert);
            }

            if (itemLayoutsToInsert.length > 0) {
              await transaction.insert(schema.itemLayouts).values(itemLayoutsToInsert);
            }

            if (itemIntegrationsToInsert.length > 0) {
              await transaction.insert(schema.integrationItems).values(itemIntegrationsToInsert);
            }
          });
        },
        handleSync(db) {
          db.transaction((transaction) => {
            transaction
              .insert(boards)
              .values({
                ...boardProps,
                id: newBoardId,
                name: input.name,
                creatorId: ctx.session.user.id,
              })
              .run();

            if (layoutsToInsert.length > 0) {
              transaction.insert(layouts).values(layoutsToInsert).run();
            }

            if (sectionsToInsert.length > 0) {
              transaction.insert(sections).values(sectionsToInsert).run();
            }

            if (sectionLayoutsToInsert.length > 0) {
              transaction.insert(sectionLayouts).values(sectionLayoutsToInsert).run();
            }

            if (sectionCollapseStatesToInsert.length > 0) {
              transaction.insert(sectionCollapseStates).values(sectionCollapseStatesToInsert).run();
            }

            if (itemsToInsert.length > 0) {
              transaction.insert(items).values(itemsToInsert).run();
            }

            if (itemLayoutsToInsert.length > 0) {
              transaction.insert(itemLayouts).values(itemLayoutsToInsert).run();
            }

            if (itemIntegrationsToInsert.length > 0) {
              transaction.insert(integrationItems).values(itemIntegrationsToInsert).run();
            }
          });
        },
      });

      return { boardId: newBoardId };
    }),
  renameBoard: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/name",
        operationId: "rename_board",
        summary: "Rename a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
      mcp: {
        enabled: true,
        description:
          "Rename a board by ID. Requires full permission on the board. REQUIRED: id (board ID), name (new unique board name)",
      },
    })
    .input(boardRenameSchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "full");

      await noBoardWithSimilarNameAsync(ctx.db, input.name, [input.id]);

      await ctx.db.update(boards).set({ name: input.name }).where(eq(boards.id, input.id));
    }),
  changeBoardVisibility: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/visibility",
        operationId: "set_board_visibility",
        summary: "Make a board public or private.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
      mcp: {
        enabled: true,
        description:
          "Change board visibility. Requires full permission on the board. REQUIRED: id (board ID), visibility ('public' or 'private'). Home boards cannot be made private",
      },
    })
    .input(boardChangeVisibilitySchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "full");
      const boardSettings = await getServerSettingByKeyAsync(ctx.db, "board");

      if (
        input.visibility !== "public" &&
        (boardSettings.homeBoardId === input.id || boardSettings.mobileHomeBoardId === input.id)
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Cannot make home board private",
        });
      }

      await ctx.db
        .update(boards)
        .set({ isPublic: input.visibility === "public" })
        .where(eq(boards.id, input.id));
    }),
  deleteBoard: protectedProcedure
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/boards/{id}",
        operationId: "delete_board",
        summary: "Delete a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
      confirm: "Delete this board with its sections and items?",
      mcp: {
        enabled: true,
        description:
          "Delete a board by its ID. Requires full permission on the board. Use board_getAllBoards to find the board ID",
      },
    })
    .input(z.object({ id: z.string() }))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "full");

      await ctx.db.delete(boards).where(eq(boards.id, input.id));
    }),
  setHomeBoard: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/home",
        operationId: "set_home_board",
        summary: "Make a board your own home board.",
        tags: ["boards"],
        protect: true,
      },
      access: "View access to the board, or a public board.",
      mcp: {
        enabled: true,
        description:
          "Set the current user's desktop home board. Requires view permission on the board. REQUIRED: id (board ID)",
      },
    })
    .input(z.object({ id: z.string() }))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "view");

      await ctx.db.update(users).set({ homeBoardId: input.id }).where(eq(users.id, ctx.session.user.id));
    }),
  setMobileHomeBoard: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/mobile-home",
        operationId: "set_mobile_home_board",
        summary: "Make a board your own home board on phones.",
        tags: ["boards"],
        protect: true,
      },
      access: "View access to the board, or a public board.",
      mcp: {
        enabled: true,
        description:
          "Set the current user's mobile home board. Requires view permission on the board. REQUIRED: id (board ID)",
      },
    })
    .input(z.object({ id: z.string() }))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "view");

      await ctx.db.update(users).set({ mobileHomeBoardId: input.id }).where(eq(users.id, ctx.session.user.id));
    }),
  getHomeBoard: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/home",
        operationId: "get_home_board",
        summary: "Show the board you land on, with its sections and items.",
        tags: ["boards"],
        protect: true,
      },
      access: "View access to the board, or a public board.",
    })
    .output(documentedOutput(getHomeBoardOutput))
    .query(async ({ ctx }) => {
      const userId = ctx.session?.user.id;
      const user = userId
        ? ((await ctx.db.query.users.findFirst({
            where: eq(users.id, userId),
          })) ?? null)
        : null;

      const homeBoardId = await getHomeIdBoardAsync(ctx.db, user, ctx.deviceType);

      if (!homeBoardId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "No home board found",
        });
      }

      const boardWhere = eq(boards.id, homeBoardId);

      await throwIfActionForbiddenAsync(ctx, boardWhere, "view");

      return await getFullBoardWithWhereAsync(ctx.db, boardWhere, ctx.session?.user.id ?? null);
    }),
  getBoardByName: publicProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/by-name",
        operationId: "get_board_by_name",
        summary: "Show a board by its name, with its sections and items.",
        tags: ["boards"],
        protect: true,
      },
      access: "View access to the board, or a public board.",
    })
    .input(boardByNameSchema)
    .output(documentedOutput(getBoardByNameOutput))
    .query(async ({ input, ctx }) => {
      const boardWhere = eq(sql`UPPER(${boards.name})`, input.name.toUpperCase());
      await throwIfActionForbiddenAsync(ctx, boardWhere, "view");

      return await getFullBoardWithWhereAsync(ctx.db, boardWhere, ctx.session?.user.id ?? null);
    }),
  // Board-as-code: read a board's full content by id (metadata + settings +
  // responsive layouts + sections + items with per-layout grid positions).
  getById: publicProcedure
    .input(byIdSchema)
    .output(fullBoardOutputSchema)
    .meta(getBoardByIdMeta)
    .query(async ({ input, ctx }) => {
      const boardWhere = eq(boards.id, input.id);
      await throwIfActionForbiddenAsync(ctx, boardWhere, "view");
      return await getFullBoardWithWhereAsync(ctx.db, boardWhere, ctx.session?.user.id ?? null);
    }),
  // ---- Granular board-as-code ops (convenience over the whole-board PUT) ----
  // Each reads the board, changes one element, and reuses saveBoardContentAsync
  // so the atomic write transaction + the `modify` gate are shared, never
  // duplicated. Each passes the board `version` it read as the optimistic-
  // concurrency token: if the board changed between that read and the write, the
  // guarded version bump matches zero rows and the save is rejected with 409
  // CONFLICT instead of clobbering the concurrent edit (#61). The whole-board PUT
  // takes the same token via an optional `expectedVersion` in its body.
  removeItem: protectedProcedure
    .input(boardItemRefSchema)
    .output(fullBoardOutputSchema)
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/boards/{id}/items/{itemId}",
        operationId: "delete_board_item",
        summary: "Remove one item from a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      confirm: "Remove this item from the board?",
      mcp: { enabled: true, description: "Remove an item from a board by itemId. Returns the saved board." },
    })
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");
      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
      const items = board.items.filter((item) => item.id !== input.itemId);
      if (items.length === board.items.length) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Item not found on this board" });
      }
      return await saveBoardContentAsync(ctx, { id: input.id, sections: board.sections, items }, board.version);
    }),
  updateItem: protectedProcedure
    .input(boardItemUpdateSchema)
    .output(fullBoardOutputSchema)
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/items/{itemId}",
        operationId: "update_board_item",
        summary: "Change one item on a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      mcp: {
        enabled: true,
        description:
          "Update one board item by itemId. Any of options, advancedOptions, integrationIds, or layouts (grid position + section per breakpoint) may be provided; only supplied fields change. Returns the saved board.",
      },
    })
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");
      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
      if (!board.items.some((item) => item.id === input.itemId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Item not found on this board" });
      }
      const items = board.items.map((item) =>
        item.id === input.itemId
          ? {
              ...item,
              ...(input.options !== undefined ? { options: input.options } : {}),
              ...(input.advancedOptions !== undefined ? { advancedOptions: input.advancedOptions } : {}),
              ...(input.integrationIds !== undefined ? { integrationIds: input.integrationIds } : {}),
              ...(input.layouts !== undefined ? { layouts: input.layouts } : {}),
            }
          : item,
      );
      return await saveBoardContentAsync(ctx, { id: input.id, sections: board.sections, items }, board.version);
    }),
  addSection: protectedProcedure
    .input(boardSectionAddSchema)
    .output(fullBoardOutputSchema)
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/boards/{id}/sections",
        operationId: "add_board_section",
        summary: "Add a section to a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      mcp: {
        enabled: true,
        description: "Add a section (category, empty, or dynamic) to a board. Returns the saved board.",
      },
    })
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");
      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
      if (board.sections.some((section) => section.id === input.section.id)) {
        throw new TRPCError({ code: "CONFLICT", message: "A section with this id already exists on the board" });
      }
      return await saveBoardContentAsync(
        ctx,
        { id: input.id, sections: [...board.sections, input.section], items: board.items },
        board.version,
      );
    }),
  updateSection: protectedProcedure
    .input(boardSectionUpdateSchema)
    .output(fullBoardOutputSchema)
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/sections/{sectionId}",
        operationId: "update_board_section",
        summary: "Change one section of a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      mcp: {
        enabled: true,
        description:
          "Replace a section by sectionId with the provided section object (category/empty/dynamic). Returns the saved board.",
      },
    })
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");
      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
      // The path id and the body's section.id must agree, otherwise the
      // whole-board diff would DELETE the path section (cascading its items'
      // layouts) and INSERT the body section as a new one - silent data loss.
      if (input.section.id !== input.sectionId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "section.id must equal the path sectionId" });
      }
      if (!board.sections.some((section) => section.id === input.sectionId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Section not found on this board" });
      }
      const sections = board.sections.map((section) => (section.id === input.sectionId ? input.section : section));
      return await saveBoardContentAsync(ctx, { id: input.id, sections, items: board.items }, board.version);
    }),
  removeSection: protectedProcedure
    .input(boardSectionRefSchema)
    .output(fullBoardOutputSchema)
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/boards/{id}/sections/{sectionId}",
        operationId: "delete_board_section",
        summary: "Remove a section from a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      confirm: "Remove this section from the board?",
      mcp: {
        enabled: true,
        description:
          "Remove a section by sectionId. Rejected if any item still references it (move or remove those items first). Returns the saved board.",
      },
    })
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");
      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
      const sections = board.sections.filter((section) => section.id !== input.sectionId);
      if (sections.length === board.sections.length) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Section not found on this board" });
      }
      const holdsItems = board.items.some((item) =>
        item.layouts.some((layout) => layout.sectionId === input.sectionId),
      );
      // Dynamic sub-sections nest under a root section via their layout's
      // parentSectionId. Deleting the parent while a child remains would orphan
      // the child (a dangling parentSectionId; a crash on later layout
      // regeneration on FK-enforcing engines). Require the child be removed first.
      const holdsNestedSections = board.sections.some(
        (section) =>
          section.kind === "dynamic" && section.layouts.some((layout) => layout.parentSectionId === input.sectionId),
      );
      if (holdsItems || holdsNestedSections) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Section is not empty (it holds items or nested sections); move or remove those first",
        });
      }
      return await saveBoardContentAsync(ctx, { id: input.id, sections, items: board.items }, board.version);
    }),
  saveLayouts: protectedProcedure
    .input(boardSaveLayoutsSchema)
    .output(fullBoardOutputSchema)
    .meta(saveLayoutsMeta)
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");

      const board = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);

      const addedLayouts = filterAddedItems(input.layouts, board.layouts);

      const layoutsToInsert: InferInsertModel<typeof layouts>[] = [];
      const itemSectionLayoutsToInsert: InferInsertModel<typeof itemLayouts>[] = [];
      const sectionLayoutsToInsert: InferInsertModel<typeof sectionLayouts>[] = [];

      for (const addedLayout of addedLayouts) {
        const layoutId = createId();

        layoutsToInsert.push({
          id: layoutId,
          name: addedLayout.name,
          columnCount: addedLayout.columnCount,
          breakpoint: addedLayout.breakpoint,
          boardId: board.id,
        });

        const sortedLayouts = board.layouts.toSorted((layoutA, layoutB) => layoutA.columnCount - layoutB.columnCount);
        // Fallback to biggest if none exists with columnCount bigger than addedLayout.columnCount
        const layoutToClone =
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
          sortedLayouts.find((layout) => layout.columnCount >= addedLayout.columnCount) ?? sortedLayouts.at(-1)!;

        const updatedBoardLayout = getUpdatedBoardLayout(board, {
          previous: {
            layoutId: layoutToClone.id,
            columnCount: layoutToClone.columnCount,
          },
          current: {
            layoutId,
            columnCount: addedLayout.columnCount,
          },
        });

        itemSectionLayoutsToInsert.push(...updatedBoardLayout.itemSectionLayouts);
        sectionLayoutsToInsert.push(...updatedBoardLayout.sectionLayouts);
      }

      if (layoutsToInsert.length > 0) {
        await ctx.db.insert(layouts).values(layoutsToInsert);
      }

      if (itemSectionLayoutsToInsert.length > 0) {
        await ctx.db.insert(itemLayouts).values(itemSectionLayoutsToInsert);
      }

      if (sectionLayoutsToInsert.length > 0) {
        await ctx.db.insert(sectionLayouts).values(sectionLayoutsToInsert);
      }

      const updatedLayouts = filterUpdatedItems(input.layouts, board.layouts);
      for (const updatedLayout of updatedLayouts) {
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const dbLayout = board.layouts.find((layout) => layout.id === updatedLayout.id)!;

        if (dbLayout.columnCount !== updatedLayout.columnCount) {
          const updatedBoardLayout = getUpdatedBoardLayout(board, {
            previous: {
              layoutId: dbLayout.id,
              columnCount: dbLayout.columnCount,
            },
            current: {
              layoutId: dbLayout.id,
              columnCount: updatedLayout.columnCount,
            },
          });

          for (const itemSectionLayout of updatedBoardLayout.itemSectionLayouts) {
            await ctx.db
              .update(itemLayouts)
              .set({
                height: itemSectionLayout.height,
                width: itemSectionLayout.width,
                xOffset: itemSectionLayout.xOffset,
                yOffset: itemSectionLayout.yOffset,
                sectionId: itemSectionLayout.sectionId,
              })
              .where(
                and(
                  eq(itemLayouts.itemId, itemSectionLayout.itemId),
                  eq(itemLayouts.layoutId, itemSectionLayout.layoutId),
                ),
              );
          }

          for (const sectionLayout of updatedBoardLayout.sectionLayouts) {
            await ctx.db
              .update(sectionLayouts)
              .set({
                height: sectionLayout.height,
                width: sectionLayout.width,
                xOffset: sectionLayout.xOffset,
                yOffset: sectionLayout.yOffset,
                parentSectionId: sectionLayout.parentSectionId,
              })
              .where(
                and(
                  eq(sectionLayouts.sectionId, sectionLayout.sectionId),
                  eq(sectionLayouts.layoutId, sectionLayout.layoutId),
                ),
              );
          }
        }

        await ctx.db
          .update(layouts)
          .set({
            name: updatedLayout.name,
            columnCount: updatedLayout.columnCount,
            breakpoint: updatedLayout.breakpoint,
          })
          .where(eq(layouts.id, updatedLayout.id));
      }

      const removedLayouts = filterRemovedItems(input.layouts, board.layouts);
      const removedLayoutIds = removedLayouts.map((layout) => layout.id);
      if (removedLayoutIds.length > 0) {
        await ctx.db.delete(layouts).where(inArray(layouts.id, removedLayoutIds));
      }

      return await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
    }),
  savePartialBoardSettings: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/boards/{id}/settings",
        operationId: "update_board_settings",
        summary: "Change the look and settings of a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      mcp: {
        enabled: true,
        description:
          "Update visual and behavior settings for a board. Requires modify permission. REQUIRED: id (board ID). Optional fields include pageTitle, metaTitle, logoImageUrl, faviconImageUrl, backgroundImageUrl, colors, opacity, customCss, itemRadius, and disableStatus",
      },
    })
    .input(boardSavePartialSettingsSchema.extend({ id: z.string() }))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");

      await ctx.db
        .update(boards)
        .set({
          // general settings
          pageTitle: input.pageTitle,
          metaTitle: input.metaTitle,
          logoImageUrl: input.logoImageUrl,
          faviconImageUrl: input.faviconImageUrl,

          // background settings
          backgroundImageUrl: input.backgroundImageUrl,
          backgroundImageAttachment: input.backgroundImageAttachment,
          backgroundImageRepeat: input.backgroundImageRepeat,
          backgroundImageSize: input.backgroundImageSize,

          // appearance settings
          primaryColor: input.primaryColor,
          secondaryColor: input.secondaryColor,
          opacity: input.opacity,
          iconColor: input.iconColor,
          itemRadius: input.itemRadius,

          // custom css
          customCss: input.customCss,

          // Behavior settings
          disableStatus: input.disableStatus,
        })
        .where(eq(boards.id, input.id));
    }),
  saveBoard: protectedProcedure
    .input(boardSaveSchema)
    .output(fullBoardOutputSchema)
    .meta(saveBoardMeta)
    .mutation(async ({ input, ctx }) => await saveBoardContentAsync(ctx, input, input.expectedVersion)),
  getBoardPermissions: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/boards/{id}/permissions",
        operationId: "get_board_permissions",
        summary: "Show who may view, change or manage a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
    })
    .input(byIdSchema)
    .output(documentedOutput(getBoardPermissionsOutput))
    .query(async ({ input, ctx }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "full");

      const dbGroupPermissions = await ctx.db.query.groupPermissions.findMany({
        where: inArray(
          groupPermissions.permission,
          getPermissionsWithParents(["board-view-all", "board-modify-all", "board-full-all"]),
        ),
        columns: {
          groupId: false,
        },
        with: {
          group: {
            columns: {
              id: true,
              name: true,
            },
          },
        },
      });

      const userPermissions = await ctx.db.query.boardUserPermissions.findMany({
        where: eq(boardUserPermissions.boardId, input.id),
        with: {
          user: {
            columns: {
              id: true,
              name: true,
              image: true,
              email: true,
            },
          },
        },
      });

      const dbGroupBoardPermission = await ctx.db.query.boardGroupPermissions.findMany({
        where: eq(boardGroupPermissions.boardId, input.id),
        with: {
          group: {
            columns: {
              id: true,
              name: true,
            },
          },
        },
      });

      return {
        inherited: dbGroupPermissions.toSorted((permissionA, permissionB) => {
          return permissionA.group.name.localeCompare(permissionB.group.name);
        }),
        users: userPermissions
          .map(({ user, permission }) => ({
            user,
            permission,
          }))
          .toSorted((permissionA, permissionB) => {
            return (permissionA.user.name ?? "").localeCompare(permissionB.user.name ?? "");
          }),
        groups: dbGroupBoardPermission
          .map(({ group, permission }) => ({
            group: {
              id: group.id,
              name: group.name,
            },
            permission,
          }))
          .toSorted((permissionA, permissionB) => {
            return permissionA.group.name.localeCompare(permissionB.group.name);
          }),
      };
    }),
  saveUserBoardPermissions: protectedProcedure
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/boards/{entityId}/permissions/users",
        operationId: "set_board_user_permissions",
        summary: "Replace the people who have access to a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
    })
    .input(boardSavePermissionsSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.entityId), "full");

      await handleTransactionsAsync(ctx.db, {
        async handleAsync(db, schema) {
          await db.transaction(async (transaction) => {
            await transaction
              .delete(schema.boardUserPermissions)
              .where(eq(boardUserPermissions.boardId, input.entityId));
            if (input.permissions.length === 0) {
              return;
            }
            await transaction.insert(schema.boardUserPermissions).values(
              input.permissions.map((permission) => ({
                userId: permission.principalId,
                permission: permission.permission,
                boardId: input.entityId,
              })),
            );
          });
        },
        handleSync(db) {
          db.transaction((transaction) => {
            transaction.delete(boardUserPermissions).where(eq(boardUserPermissions.boardId, input.entityId)).run();
            if (input.permissions.length === 0) {
              return;
            }
            transaction
              .insert(boardUserPermissions)
              .values(
                input.permissions.map((permission) => ({
                  userId: permission.principalId,
                  permission: permission.permission,
                  boardId: input.entityId,
                })),
              )
              .run();
          });
        },
      });
    }),
  saveGroupBoardPermissions: protectedProcedure
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/boards/{entityId}/permissions/groups",
        operationId: "set_board_group_permissions",
        summary: "Replace the groups that have access to a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Full access to the board.",
    })
    .input(boardSavePermissionsSchema)
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.entityId), "full");

      await handleTransactionsAsync(ctx.db, {
        async handleAsync(db, schema) {
          await db.transaction(async (transaction) => {
            await transaction
              .delete(schema.boardGroupPermissions)
              .where(eq(boardGroupPermissions.boardId, input.entityId));
            if (input.permissions.length === 0) {
              return;
            }
            await transaction.insert(schema.boardGroupPermissions).values(
              input.permissions.map((permission) => ({
                groupId: permission.principalId,
                permission: permission.permission,
                boardId: input.entityId,
              })),
            );
          });
        },
        handleSync(db) {
          db.transaction((transaction) => {
            transaction.delete(boardGroupPermissions).where(eq(boardGroupPermissions.boardId, input.entityId)).run();
            if (input.permissions.length === 0) {
              return;
            }
            transaction
              .insert(boardGroupPermissions)
              .values(
                input.permissions.map((permission) => ({
                  groupId: permission.principalId,
                  permission: permission.permission,
                  boardId: input.entityId,
                })),
              )
              .run();
          });
        },
      });
    }),
  importOldmarrConfig: permissionRequiredProcedure
    .requiresPermission("board-create")
    .input(importJsonFileSchema)
    .mutation(async ({ input, ctx }) => {
      const content = await input.file.text();
      const oldmarr = oldmarrConfigSchema.parse(JSON.parse(content));
      await importOldmarrAsync(ctx.db, oldmarr, input.configuration);
    }),
  importOldmarrBoard: permissionRequiredProcedure
    .requiresPermission("board-create")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/boards/import",
        operationId: "import_board",
        summary: "Create a board from an exported Homarr configuration of the versions before 1.0.",
        tags: ["boards"],
        protect: true,
      },
    })
    .input(
      oldmarrImportConfigurationSchema.extend({
        config: z
          .record(z.string(), anyValue("The format belongs to old Homarr versions and is checked when it is read."))
          .describe("The content of the exported JSON file."),
      }),
    )
    .output(z.void())
    .mutation(async ({ input: { config, ...configuration }, ctx }) => {
      const oldmarr = oldmarrConfigSchema.safeParse(config);
      if (!oldmarr.success) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The configuration is not a valid export",
          cause: oldmarr.error,
        });
      }
      await importOldmarrAsync(ctx.db, oldmarr.data, configuration);
    }),
  addItem: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/boards/items",
        operationId: "add_board_item",
        summary: "Add an item to a board.",
        tags: ["boards"],
        protect: true,
      },
      access: "Modify access to the board.",
      mcp: {
        enabled: true,
        description:
          "Add a widget/app item to a board. Automatically places it in the first empty section at the next free grid position. Provide boardId (from board_getAllBoards), kind (widget type like 'app', 'weather', etc.), optional options map, and optional integrationIds array. Returns { itemId }",
      },
    })
    .input(addItemToBoardSchema)
    .output(z.object({ itemId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.boardId), "modify");

      if (input.integrationIds.length > 0) {
        const existing = await ctx.db.query.integrations.findMany({
          columns: { id: true },
          where: inArray(integrations.id, input.integrationIds),
        });
        const validIds = new Set(existing.map((row) => row.id));
        const invalid = input.integrationIds.filter((id) => !validIds.has(id));
        if (invalid.length > 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Invalid integration IDs: ${invalid.join(", ")}` });
        }

        // Board "modify" is not enough to bind an arbitrary integration. Without
        // this, anyone who can create a board could bind an integration id they
        // merely learned of and reach its decrypted data through the widget
        // request path. Every binding here is new, so a plain check applies.
        await throwIfIntegrationsNotBindableAsync(ctx, input.integrationIds);
      }

      const board = await ctx.db.query.boards.findFirst({
        where: eq(boards.id, input.boardId),
        with: {
          sections: true,
          layouts: true,
          items: { with: { layouts: true } },
        },
      });

      if (!board) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Board not found" });
      }

      const emptySection = board.sections
        .filter((s) => s.kind === "empty")
        .toSorted((a, b) => (a.yOffset ?? 0) - (b.yOffset ?? 0))[0];

      if (!emptySection) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Board has no empty section to place items in" });
      }

      const itemId = createId();

      await ctx.db.insert(items).values({
        id: itemId,
        boardId: input.boardId,
        kind: input.kind,
        options: superjson.stringify(input.options),
        advancedOptions: emptySuperJSON,
      });

      const layoutRows: (typeof itemLayouts.$inferInsert)[] = [];

      for (const layout of board.layouts) {
        const existingInSection = board.items
          .flatMap((item) => item.layouts)
          .filter((il) => il.sectionId === emptySection.id && il.layoutId === layout.id);

        const occupied: boolean[][] = [];
        for (const il of existingInSection) {
          for (let y = il.yOffset; y < il.yOffset + il.height; y++) {
            while (occupied.length <= y) occupied.push(Array.from<boolean>({ length: layout.columnCount }).fill(false));
            const occupiedRow = occupied[y];
            if (!occupiedRow) continue;
            for (let x = il.xOffset; x < il.xOffset + il.width; x++) {
              occupiedRow[x] = true;
            }
          }
        }

        const defaultSize = widgetDefaultSizes[input.kind as WidgetKind] ?? { width: 1, height: 1 };

        const fitsAt = (x: number, y: number) => {
          if (x + defaultSize.width > layout.columnCount) return false;
          for (let dy = 0; dy < defaultSize.height; dy++) {
            const row = occupied[y + dy];
            if (!row) continue;
            for (let dx = 0; dx < defaultSize.width; dx++) {
              if (row[x + dx]) return false;
            }
          }
          return true;
        };

        let placed = false;
        for (let y = 0; y < 9999 && !placed; y++) {
          if (!occupied[y]) occupied.push(Array.from<boolean>({ length: layout.columnCount }).fill(false));
          for (let x = 0; x < layout.columnCount && !placed; x++) {
            if (fitsAt(x, y)) {
              layoutRows.push({
                itemId,
                sectionId: emptySection.id,
                layoutId: layout.id,
                xOffset: x,
                yOffset: y,
                width: defaultSize.width,
                height: defaultSize.height,
              });
              placed = true;
            }
          }
        }

        if (!placed) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Board section is full, no free grid position available",
          });
        }
      }

      if (layoutRows.length > 0) {
        await ctx.db.insert(itemLayouts).values(layoutRows);
      }

      if (input.integrationIds.length > 0) {
        await ctx.db
          .insert(integrationItems)
          .values(input.integrationIds.map((integrationId) => ({ itemId, integrationId })));
      }

      return { itemId };
    }),
});

/**
 * Get the home board id of the user with the given device type
 * For an example of a user with deviceType = 'mobile' it would go through the following order:
 * 1. user.mobileHomeBoardId
 * 2. user.homeBoardId
 * 3. group.mobileHomeBoardId of the lowest positions group
 * 4. group.homeBoardId of the lowest positions group
 * 5. everyoneGroup.mobileHomeBoardId
 * 6. everyoneGroup.homeBoardId
 * 7. serverSettings.mobileHomeBoardId
 * 8. serverSettings.homeBoardId
 * 9. show NOT_FOUND error
 */
const getHomeIdBoardAsync = async (
  db: Database,
  user: InferSelectModel<typeof users> | null,
  deviceType: DeviceType,
) => {
  const settingKey = deviceType === "mobile" ? "mobileHomeBoardId" : "homeBoardId";

  if (!user) {
    const boardSettings = await getServerSettingByKeyAsync(db, "board");
    return boardSettings[settingKey] ?? boardSettings.homeBoardId;
  }

  if (user[settingKey]) return user[settingKey];
  if (user.homeBoardId) return user.homeBoardId;

  const lowestGroupExceptEveryone = await db
    .select({
      homeBoardId: groups.homeBoardId,
      mobileHomeBoardId: groups.mobileHomeBoardId,
    })
    .from(groups)
    .leftJoin(groupMembers, eq(groups.id, groupMembers.groupId))
    .where(
      and(
        eq(groupMembers.userId, user.id),
        not(eq(groups.name, everyoneGroup)),
        not(isNull(groups[settingKey])),
        not(isNull(groups.homeBoardId)),
      ),
    )
    .orderBy(asc(groups.position))
    .limit(1)
    .then((result) => result[0]);

  if (lowestGroupExceptEveryone?.[settingKey]) return lowestGroupExceptEveryone[settingKey];
  if (lowestGroupExceptEveryone?.homeBoardId) return lowestGroupExceptEveryone.homeBoardId;

  const dbEveryoneGroup = await db.query.groups.findFirst({
    where: eq(groups.name, everyoneGroup),
  });

  if (dbEveryoneGroup?.[settingKey]) return dbEveryoneGroup[settingKey];
  if (dbEveryoneGroup?.homeBoardId) return dbEveryoneGroup.homeBoardId;

  const boardSettings = await getServerSettingByKeyAsync(db, "board");
  return boardSettings[settingKey] ?? boardSettings.homeBoardId;
};

const noBoardWithSimilarNameAsync = async (db: Database, name: string, ignoredIds: string[] = []) => {
  const boards = await db.query.boards.findMany({
    columns: {
      id: true,
      name: true,
    },
  });

  const board = boards.find(
    (board) => board.name.toLowerCase() === name.toLowerCase() && !ignoredIds.includes(board.id),
  );

  if (board) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Board with similar name already exists",
    });
  }
};

const getUpdatedBoardLayout = (
  board: Awaited<ReturnType<typeof getFullBoardWithWhereAsync>>,
  options: {
    previous: {
      layoutId: string;
      columnCount: number;
    };
    current: {
      layoutId: string;
      columnCount: number;
    };
  },
) => {
  const itemSectionLayoutsCollection: InferInsertModel<typeof itemLayouts>[] = [];
  const sectionLayoutsCollection: InferInsertModel<typeof sectionLayouts>[] = [];

  const elements = getElementsForLayout(board, options.previous.layoutId);
  const rootSections = board.sections.filter((section) => section.kind !== "dynamic");

  for (const rootSection of rootSections) {
    const result = generateResponsiveGridFor({
      items: elements,
      previousWidth: options.previous.columnCount,
      width: options.current.columnCount,
      sectionId: rootSection.id,
    });

    itemSectionLayoutsCollection.push(
      ...board.items
        .map((item): InferInsertModel<typeof itemLayouts> | null => {
          const currentElement = result.items.find((element) => element.type === "item" && element.id === item.id);

          if (!currentElement) {
            return null;
          }

          return {
            itemId: item.id,
            layoutId: options.current.layoutId,
            sectionId: currentElement.sectionId,
            height: currentElement.height,
            width: currentElement.width,
            xOffset: currentElement.xOffset,
            yOffset: currentElement.yOffset,
          };
        })
        .filter((item) => item !== null),
    );

    sectionLayoutsCollection.push(
      ...board.sections
        .filter((section) => section.kind === "dynamic")
        .map((section): InferInsertModel<typeof sectionLayouts> | null => {
          const currentElement = result.items.find(
            (element) => element.type === "section" && element.id === section.id,
          );

          if (!currentElement) {
            return null;
          }

          return {
            layoutId: options.current.layoutId,
            sectionId: section.id,
            parentSectionId: currentElement.sectionId,
            height: currentElement.height,
            width: currentElement.width,
            xOffset: currentElement.xOffset,
            yOffset: currentElement.yOffset,
          };
        })
        .filter((section) => section !== null),
    );
  }

  return {
    itemSectionLayouts: itemSectionLayoutsCollection,
    sectionLayouts: sectionLayoutsCollection,
  };
};

const getElementsForLayout = (board: Awaited<ReturnType<typeof getFullBoardWithWhereAsync>>, layoutId: string) => {
  const sectionElements = board.sections
    .filter((section) => section.kind === "dynamic")
    .map((section) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const clonedLayout = section.layouts.find((sectionLayout) => sectionLayout.layoutId === layoutId)!;

      return {
        id: section.id,
        type: "section" as const,
        height: clonedLayout.height,
        width: clonedLayout.width,
        xOffset: clonedLayout.xOffset,
        yOffset: clonedLayout.yOffset,
        sectionId: clonedLayout.parentSectionId,
      };
    });

  const itemElements = board.items.map((item) => {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const clonedLayout = item.layouts.find((itemLayout) => itemLayout.layoutId === layoutId)!;

    return {
      id: item.id,
      type: "item" as const,
      height: clonedLayout.height,
      width: clonedLayout.width,
      xOffset: clonedLayout.xOffset,
      yOffset: clonedLayout.yOffset,
      sectionId: clonedLayout.sectionId,
    };
  });

  return [...itemElements, ...sectionElements];
};

const getFullBoardWithWhereAsync = async (db: Database, where: SQL<unknown>, userId: string | null) => {
  const groupsOfCurrentUser = await db.query.groupMembers.findMany({
    where: eq(groupMembers.userId, userId ?? ""),
  });
  const board = await db.query.boards.findFirst({
    where,
    with: {
      creator: {
        columns: {
          id: true,
          name: true,
          image: true,
          email: true,
        },
      },
      sections: {
        with: {
          collapseStates: {
            where: eq(sectionCollapseStates.userId, userId ?? ""),
          },
          layouts: true,
        },
      },
      items: {
        with: {
          integrations: {
            with: {
              integration: true,
            },
          },
          layouts: true,
        },
      },
      layouts: true,
      userPermissions: {
        where: eq(boardUserPermissions.userId, userId ?? ""),
        columns: {
          permission: true,
        },
      },
      groupPermissions: {
        where: inArray(boardGroupPermissions.groupId, groupsOfCurrentUser.map((group) => group.groupId).concat("")),
      },
    },
  });

  if (!board) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Board not found",
    });
  }

  const { sections, items, layouts, ...otherBoardProperties } = board;

  return {
    ...otherBoardProperties,
    layouts: layouts
      .map(({ boardId: _, ...layout }) => layout)
      .toSorted((layoutA, layoutB) => layoutA.breakpoint - layoutB.breakpoint),
    sections: sections.map(({ collapseStates, ...section }) =>
      parseSection({
        ...section,
        xOffset: section.xOffset,
        yOffset: section.yOffset,
        options: superjson.parse(section.options ?? emptySuperJSON),
        layouts: section.layouts.map((layout) => ({
          xOffset: layout.xOffset,
          yOffset: layout.yOffset,
          width: layout.width,
          height: layout.height,
          parentSectionId: layout.parentSectionId,
          layoutId: layout.layoutId,
        })),
        collapsed: collapseStates.at(0)?.collapsed ?? false,
      }),
    ),
    items: items
      .map(({ integrations: itemIntegrations, ...item }) =>
        parseItem({
          ...item,
          layouts: item.layouts.map((layout) => ({
            xOffset: layout.xOffset,
            yOffset: layout.yOffset,
            width: layout.width,
            height: layout.height,
            layoutId: layout.layoutId,
            sectionId: layout.sectionId,
          })),
          integrationIds: itemIntegrations.map((item) => item.integration.id),
          advancedOptions: superjson.parse<BoardItemAdvancedOptions>(item.advancedOptions),
          options: superjson.parse<Record<string, unknown>>(item.options),
        }),
      )
      .filter((item): item is NonNullable<typeof item> => item !== null),
  };
};

// Binding an integration to a board item grants real, decrypted access to it
// through the widget request path, so board "modify" alone must not authorise
// it. Rejects rather than silently dropping, so a caller learns why their widget
// did not save.
const throwIfIntegrationsNotBindableAsync = async (
  ctx: { db: Database; session: Session },
  integrationIds: string[],
) => {
  const bindable = await new IntegrationAccessControl(ctx.db, ctx.session.user).filterBindableIntegrationIdsAsync(
    integrationIds,
  );
  const forbidden = integrationIds.filter((id) => !bindable.includes(id));
  if (forbidden.length > 0) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `No access to integrations: ${forbidden.join(", ")}`,
    });
  }
};

// Shared board-content persistence (extracted from saveBoard so the granular
// item/section endpoints can reuse the same atomic transaction + the `modify`
// gate without a router self-reference). Returns the saved board.
const saveBoardContentAsync = async (
  ctx: { db: Database; session: Session },
  input: z.infer<typeof boardSaveSchema>,
  // Optimistic concurrency: the board version the caller observed when it read
  // the board it is now writing back. When provided, the write bumps the version
  // only if it still matches - a concurrent commit in between makes the guarded
  // update match zero rows, and we roll back with 409 CONFLICT rather than
  // clobber the other edit. When undefined the version is still bumped (so other
  // readers notice the change) but no conflict is enforced. See #61.
  expectedVersion?: number,
) => {
  await throwIfActionForbiddenAsync(ctx, eq(boards.id, input.id), "modify");

  const dbBoard = await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);

  // Delta check, not a blanket filter. Boards on existing installs already carry
  // bindings made before this rule existed; silently dropping them would break
  // working widgets on the next save by anyone. Only ids the caller is adding
  // have to be earned.
  const previousIntegrationIds = new Set(dbBoard.items.flatMap(({ integrationIds }) => integrationIds));
  const addedIntegrationIds = [
    ...new Set(
      input.items.flatMap(({ integrationIds }) => integrationIds).filter((id) => !previousIntegrationIds.has(id)),
    ),
  ];
  if (addedIntegrationIds.length > 0) {
    await throwIfIntegrationsNotBindableAsync(ctx, addedIntegrationIds);
  }

  const conflictError = new TRPCError({
    code: "CONFLICT",
    message: "This board was modified by another request. Reload the latest board and retry.",
  });

  await handleTransactionsAsync(ctx.db, {
    async handleAsync(db, schema) {
      await db.transaction(async (transaction) => {
        // Optimistic-concurrency guard, first so a conflict rolls back the
        // whole write. Conditionally bump the version and check how many rows
        // the guarded update actually matched - zero means the version moved
        // since the caller read it. We must count matched rows (not re-read
        // the value): a concurrent op bumps by exactly 1, so the resulting
        // value can equal expected + 1 even when our own update matched
        // nothing. Result shape differs per driver (postgres: { rowCount },
        // mysql2: [ResultSetHeader]).
        const updateResult = await transaction
          .update(schema.boards)
          .set({ version: sql`${schema.boards.version} + 1` })
          .where(
            expectedVersion === undefined
              ? eq(schema.boards.id, input.id)
              : and(eq(schema.boards.id, input.id), eq(schema.boards.version, expectedVersion)),
          );
        if (expectedVersion !== undefined) {
          const affectedRows = isPostgresql()
            ? ((updateResult as unknown as { rowCount: number | null }).rowCount ?? 0)
            : ((updateResult as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0);
          if (affectedRows === 0) {
            throw conflictError;
          }
        }

        const addedSections = filterAddedItems(input.sections, dbBoard.sections);

        if (addedSections.length > 0) {
          await transaction.insert(schema.sections).values(
            addedSections.map((section) => ({
              id: section.id,
              kind: section.kind,
              yOffset: section.kind !== "dynamic" ? section.yOffset : null,
              xOffset: section.kind === "dynamic" ? null : 0,
              options: section.kind === "dynamic" ? superjson.stringify(section.options) : emptySuperJSON,
              name: "name" in section ? section.name : null,
              boardId: dbBoard.id,
            })),
          );

          if (addedSections.some((section) => section.kind === "dynamic")) {
            await transaction.insert(schema.sectionLayouts).values(
              addedSections
                .filter((section) => section.kind === "dynamic")
                .flatMap((section) =>
                  section.layouts.map((sectionLayout): InferInsertModel<typeof schema.sectionLayouts> => ({
                    layoutId: sectionLayout.layoutId,
                    sectionId: section.id,
                    parentSectionId: sectionLayout.parentSectionId,
                    height: sectionLayout.height,
                    width: sectionLayout.width,
                    xOffset: sectionLayout.xOffset,
                    yOffset: sectionLayout.yOffset,
                  })),
                ),
            );
          }
        }

        const addedItems = filterAddedItems(input.items, dbBoard.items);

        if (addedItems.length > 0) {
          await transaction.insert(schema.items).values(
            addedItems.map((item) => ({
              id: item.id,
              kind: item.kind,
              options: superjson.stringify(item.options),
              advancedOptions: superjson.stringify(item.advancedOptions),
              boardId: dbBoard.id,
            })),
          );
          await transaction.insert(schema.itemLayouts).values(
            addedItems.flatMap((item) =>
              item.layouts.map((layoutSection): InferInsertModel<typeof schema.itemLayouts> => ({
                layoutId: layoutSection.layoutId,
                sectionId: layoutSection.sectionId,
                itemId: item.id,
                height: layoutSection.height,
                width: layoutSection.width,
                xOffset: layoutSection.xOffset,
                yOffset: layoutSection.yOffset,
              })),
            ),
          );
        }

        const inputIntegrationRelations = input.items.flatMap(({ integrationIds, id: itemId }) =>
          integrationIds.map((integrationId) => ({
            integrationId,
            itemId,
          })),
        );
        const dbIntegrationRelations = dbBoard.items.flatMap(({ integrationIds, id: itemId }) =>
          integrationIds.map((integrationId) => ({
            integrationId,
            itemId,
          })),
        );
        const addedIntegrationRelations = inputIntegrationRelations.filter(
          (inputRelation) =>
            !dbIntegrationRelations.some(
              (dbRelation) =>
                dbRelation.itemId === inputRelation.itemId && dbRelation.integrationId === inputRelation.integrationId,
            ),
        );

        if (addedIntegrationRelations.length > 0) {
          await transaction.insert(schema.integrationItems).values(
            addedIntegrationRelations.map((relation) => ({
              itemId: relation.itemId,
              integrationId: relation.integrationId,
            })),
          );
        }

        const updatedItems = filterUpdatedItems(input.items, dbBoard.items);

        for (const item of updatedItems) {
          await transaction
            .update(schema.items)
            .set({
              kind: item.kind,
              options: superjson.stringify(item.options),
              advancedOptions: superjson.stringify(item.advancedOptions),
            })
            .where(eq(schema.items.id, item.id));

          for (const itemSectionLayout of item.layouts) {
            await transaction
              .update(schema.itemLayouts)
              .set({
                height: itemSectionLayout.height,
                width: itemSectionLayout.width,
                xOffset: itemSectionLayout.xOffset,
                yOffset: itemSectionLayout.yOffset,
                sectionId: itemSectionLayout.sectionId,
              })
              .where(
                and(
                  eq(schema.itemLayouts.itemId, item.id),
                  eq(schema.itemLayouts.layoutId, itemSectionLayout.layoutId),
                ),
              );
          }
        }

        const updatedSections = filterUpdatedItems(input.sections, dbBoard.sections);

        for (const section of updatedSections) {
          const prev = dbBoard.sections.find((dbSection) => dbSection.id === section.id);
          await transaction
            .update(schema.sections)
            .set({
              yOffset: prev?.kind !== "dynamic" && "yOffset" in section ? section.yOffset : null,
              xOffset: prev?.kind !== "dynamic" && "yOffset" in section ? 0 : null,
              options: section.kind === "dynamic" ? superjson.stringify(section.options) : emptySuperJSON,
              name: prev?.kind === "category" && "name" in section ? section.name : null,
            })
            .where(eq(schema.sections.id, section.id));

          if (section.kind !== "dynamic") continue;

          for (const sectionLayout of section.layouts) {
            await transaction
              .update(schema.sectionLayouts)
              .set({
                height: sectionLayout.height,
                width: sectionLayout.width,
                xOffset: sectionLayout.xOffset,
                yOffset: sectionLayout.yOffset,
                parentSectionId: sectionLayout.parentSectionId,
              })
              .where(
                and(
                  eq(schema.sectionLayouts.sectionId, section.id),
                  eq(schema.sectionLayouts.layoutId, sectionLayout.layoutId),
                ),
              );
          }
        }

        const removedIntegrationRelations = dbIntegrationRelations.filter(
          (dbRelation) =>
            !inputIntegrationRelations.some(
              (inputRelation) =>
                dbRelation.itemId === inputRelation.itemId && dbRelation.integrationId === inputRelation.integrationId,
            ),
        );

        for (const relation of removedIntegrationRelations) {
          await transaction
            .delete(schema.integrationItems)
            .where(
              and(
                eq(integrationItems.itemId, relation.itemId),
                eq(integrationItems.integrationId, relation.integrationId),
              ),
            );
        }

        const removedItems = filterRemovedItems(input.items, dbBoard.items);

        const itemIds = removedItems.map((item) => item.id);
        if (itemIds.length > 0) {
          await transaction.delete(schema.items).where(inArray(schema.items.id, itemIds));
        }

        const removedSections = filterRemovedItems(input.sections, dbBoard.sections);
        const sectionIds = removedSections.map((section) => section.id);

        if (sectionIds.length > 0) {
          await transaction.delete(schema.sections).where(inArray(schema.sections.id, sectionIds));
        }
      });
    },
    handleSync(db) {
      db.transaction((transaction) => {
        // Optimistic-concurrency guard (see handleAsync). better-sqlite3
        // reports affected rows synchronously; zero rows means a version
        // mismatch, so we throw and better-sqlite3 rolls the transaction back.
        const bump = transaction
          .update(boards)
          .set({ version: sql`${boards.version} + 1` })
          .where(
            expectedVersion === undefined
              ? eq(boards.id, input.id)
              : and(eq(boards.id, input.id), eq(boards.version, expectedVersion)),
          )
          .run();
        if (expectedVersion !== undefined && bump.changes === 0) {
          throw conflictError;
        }

        const addedSections = filterAddedItems(input.sections, dbBoard.sections);

        if (addedSections.length > 0) {
          transaction
            .insert(sections)
            .values(
              addedSections.map((section) => ({
                id: section.id,
                kind: section.kind,
                yOffset: section.kind !== "dynamic" ? section.yOffset : null,
                xOffset: section.kind === "dynamic" ? null : 0,
                options: section.kind === "dynamic" ? superjson.stringify(section.options) : emptySuperJSON,
                name: "name" in section ? section.name : null,
                boardId: dbBoard.id,
              })),
            )
            .run();

          if (addedSections.some((section) => section.kind === "dynamic")) {
            transaction
              .insert(sectionLayouts)
              .values(
                addedSections
                  .filter((section) => section.kind === "dynamic")
                  .flatMap((section) =>
                    section.layouts.map((sectionLayout): InferInsertModel<typeof sectionLayouts> => ({
                      layoutId: sectionLayout.layoutId,
                      sectionId: section.id,
                      parentSectionId: sectionLayout.parentSectionId,
                      height: sectionLayout.height,
                      width: sectionLayout.width,
                      xOffset: sectionLayout.xOffset,
                      yOffset: sectionLayout.yOffset,
                    })),
                  ),
              )
              .run();
          }
        }

        const addedItems = filterAddedItems(input.items, dbBoard.items);

        if (addedItems.length > 0) {
          transaction
            .insert(items)
            .values(
              addedItems.map((item) => ({
                id: item.id,
                kind: item.kind,
                options: superjson.stringify(item.options),
                advancedOptions: superjson.stringify(item.advancedOptions),
                boardId: dbBoard.id,
              })),
            )
            .run();
          transaction
            .insert(itemLayouts)
            .values(
              addedItems.flatMap((item) =>
                item.layouts.map((layoutSection): InferInsertModel<typeof itemLayouts> => ({
                  layoutId: layoutSection.layoutId,
                  sectionId: layoutSection.sectionId,
                  itemId: item.id,
                  height: layoutSection.height,
                  width: layoutSection.width,
                  xOffset: layoutSection.xOffset,
                  yOffset: layoutSection.yOffset,
                })),
              ),
            )
            .run();
        }

        const inputIntegrationRelations = input.items.flatMap(({ integrationIds, id: itemId }) =>
          integrationIds.map((integrationId) => ({
            integrationId,
            itemId,
          })),
        );
        const dbIntegrationRelations = dbBoard.items.flatMap(({ integrationIds, id: itemId }) =>
          integrationIds.map((integrationId) => ({
            integrationId,
            itemId,
          })),
        );
        const addedIntegrationRelations = inputIntegrationRelations.filter(
          (inputRelation) =>
            !dbIntegrationRelations.some(
              (dbRelation) =>
                dbRelation.itemId === inputRelation.itemId && dbRelation.integrationId === inputRelation.integrationId,
            ),
        );

        if (addedIntegrationRelations.length > 0) {
          transaction
            .insert(integrationItems)
            .values(
              addedIntegrationRelations.map((relation) => ({
                itemId: relation.itemId,
                integrationId: relation.integrationId,
              })),
            )
            .run();
        }

        const updatedItems = filterUpdatedItems(input.items, dbBoard.items);

        for (const item of updatedItems) {
          transaction
            .update(items)
            .set({
              kind: item.kind,
              options: superjson.stringify(item.options),
              advancedOptions: superjson.stringify(item.advancedOptions),
            })
            .where(eq(items.id, item.id))
            .run();

          for (const itemSectionLayout of item.layouts) {
            transaction
              .update(itemLayouts)
              .set({
                height: itemSectionLayout.height,
                width: itemSectionLayout.width,
                xOffset: itemSectionLayout.xOffset,
                yOffset: itemSectionLayout.yOffset,
                sectionId: itemSectionLayout.sectionId,
              })
              .where(and(eq(itemLayouts.itemId, item.id), eq(itemLayouts.layoutId, itemSectionLayout.layoutId)))
              .run();
          }
        }

        const updatedSections = filterUpdatedItems(input.sections, dbBoard.sections);

        for (const section of updatedSections) {
          const prev = dbBoard.sections.find((dbSection) => dbSection.id === section.id);
          transaction
            .update(sections)
            .set({
              yOffset: prev?.kind !== "dynamic" && "yOffset" in section ? section.yOffset : null,
              xOffset: prev?.kind !== "dynamic" && "yOffset" in section ? 0 : null,
              options: section.kind === "dynamic" ? superjson.stringify(section.options) : emptySuperJSON,
              name: prev?.kind === "category" && "name" in section ? section.name : null,
            })
            .where(eq(sections.id, section.id))
            .run();

          if (section.kind !== "dynamic") continue;

          for (const sectionLayout of section.layouts) {
            transaction
              .update(sectionLayouts)
              .set({
                height: sectionLayout.height,
                width: sectionLayout.width,
                xOffset: sectionLayout.xOffset,
                yOffset: sectionLayout.yOffset,
                parentSectionId: sectionLayout.parentSectionId,
              })
              .where(and(eq(sectionLayouts.sectionId, section.id), eq(sectionLayouts.layoutId, sectionLayout.layoutId)))
              .run();
          }
        }

        const removedIntegrationRelations = dbIntegrationRelations.filter(
          (dbRelation) =>
            !inputIntegrationRelations.some(
              (inputRelation) =>
                dbRelation.itemId === inputRelation.itemId && dbRelation.integrationId === inputRelation.integrationId,
            ),
        );

        for (const relation of removedIntegrationRelations) {
          transaction
            .delete(integrationItems)
            .where(
              and(
                eq(integrationItems.itemId, relation.itemId),
                eq(integrationItems.integrationId, relation.integrationId),
              ),
            )
            .run();
        }

        const removedItems = filterRemovedItems(input.items, dbBoard.items);

        const itemIds = removedItems.map((item) => item.id);
        if (itemIds.length > 0) {
          transaction.delete(items).where(inArray(items.id, itemIds)).run();
        }

        const removedSections = filterRemovedItems(input.sections, dbBoard.sections);
        const sectionIds = removedSections.map((section) => section.id);

        if (sectionIds.length > 0) {
          transaction.delete(sections).where(inArray(sections.id, sectionIds)).run();
        }
      });
    },
  });

  return await getFullBoardWithWhereAsync(ctx.db, eq(boards.id, input.id), ctx.session.user.id);
};

const boardLogger = createLogger({ module: "board" });

const parseItem = (item: unknown) => {
  const result = outputItemSchema.safeParse(item);

  if (!result.success) {
    boardLogger.warn("Failed to parse board item, skipping", { error: result.error.message });
    return null;
  }
  return result.data;
};

const parseSection = (section: unknown) => {
  const result = sectionSchema.safeParse(section);

  if (!result.success) {
    throw new Error(result.error.message);
  }
  return result.data;
};

const filterAddedItems = <TInput extends { id: string }>(inputArray: TInput[], dbArray: TInput[]) =>
  inputArray.filter((inputItem) => !dbArray.some((dbItem) => dbItem.id === inputItem.id));

const filterRemovedItems = <TInput extends { id: string }>(inputArray: TInput[], dbArray: TInput[]) =>
  dbArray.filter((dbItem) => !inputArray.some((inputItem) => dbItem.id === inputItem.id));

const filterUpdatedItems = <TInput extends { id: string }>(inputArray: TInput[], dbArray: TInput[]) =>
  inputArray.filter((inputItem) => dbArray.some((dbItem) => dbItem.id === inputItem.id));
