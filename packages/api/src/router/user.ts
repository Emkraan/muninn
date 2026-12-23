import { TRPCError } from "@trpc/server";
import type { MySqlRawQueryResult } from "drizzle-orm/mysql2";
import type { QueryResult } from "pg";
import { z } from "zod/v4";

import { comparePasswordsAsync, hashPasswordAsync } from "@homarr/auth";
import { createId } from "@homarr/common";
import { createLogger } from "@homarr/core/infrastructure/logs";
import type { Database } from "@homarr/db";
import { and, eq, handleTransactionsAsync, inArray, like, likeInsensitive, or } from "@homarr/db";
import { getMaxGroupPositionAsync } from "@homarr/db/queries";
import {
  appGroupPermissions,
  apps,
  appUserPermissions,
  boardGroupPermissions,
  boards,
  boardUserPermissions,
  groupMembers,
  groupPermissions,
  groups,
  integrationGroupPermissions,
  integrations,
  integrationUserPermissions,
  invites,
  users,
} from "@homarr/db/schema";
import { selectUserSchema } from "@homarr/db/validationSchemas";
import type { AppPermission, BoardPermission, IntegrationPermission, SupportedAuthProvider } from "@homarr/definitions";
import {
  appPermissions,
  boardPermissions,
  credentialsAdminGroup,
  getPermissionsWithChildren,
  integrationPermissions,
  supportedAuthProviders,
  groupPermissionKeys,
} from "@homarr/definitions";
import { byIdSchema } from "@homarr/validation/common";
import type { userBaseCreateSchema } from "@homarr/validation/user";
import {
  userChangeColorSchemeSchema,
  userChangeHomeBoardsSchema,
  userChangePasswordApiSchema,
  userCreateSchema,
  userEditProfileSchema,
  userEnableRightClickOnWidgetsSchema,
  userFirstDayOfWeekSchema,
  userInitSchema,
  userPingIconsEnabledSchema,
  userRegistrationApiSchema,
} from "@homarr/validation/user";

import { convertIntersectionToZodObject } from "../schema-merger";
import {
  createTRPCRouter,
  isDemoMode,
  onboardingProcedure,
  permissionRequiredProcedure,
  protectedProcedure,
  publicProcedure,
} from "../trpc";
import { throwIfActionForbiddenAsync as throwIfAppActionForbiddenAsync } from "./app/app-access";
import { throwIfActionForbiddenAsync as throwIfBoardActionForbiddenAsync } from "./board/board-access";
import { throwIfActionForbiddenAsync as throwIfIntegrationActionForbiddenAsync } from "./integration/integration-access";
import { throwIfCredentialsDisabled } from "./invite/checks";
import { nextOnboardingStepAsync } from "./onboard/onboard-queries";
import { changeSearchPreferencesAsync, changeSearchPreferencesInputSchema } from "./user/change-search-preferences";
import { documentedOutput } from "../documented-output";
import { getTourStatusOutput } from "../output-schemas/user";

const logger = createLogger({ module: "userRouter" });

// Shape of a single accessible resource in the per-user access view. `source`
// distinguishes a direct per-user grant (editable from this view) from a grant
// inherited through group membership (read-only here).
const accessItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  permission: z.string(),
  source: z.enum(["direct", "group"]),
});

const userAccessOutputSchema = z.object({
  apps: z.array(accessItemSchema),
  boards: z.array(accessItemSchema),
  integrations: z.array(accessItemSchema),
});

type AccessItem = z.infer<typeof accessItemSchema>;

// Higher number = stronger permission. The permission join tables key on
// (resourceId, principalId, permission), so a principal can hold several rows
// for one resource; these ranks collapse them to the single strongest one.
const appPermissionRank: Record<AppPermission, number> = { use: 1, modify: 2, full: 3 };
const boardPermissionRank: Record<BoardPermission, number> = { view: 1, modify: 2, full: 3 };
const integrationPermissionRank: Record<IntegrationPermission, number> = { use: 1, interact: 2, full: 3 };

// Merge direct (per-user) and group-inherited grants into one entry per
// resource. A direct grant always wins over an inherited one (it is the row an
// admin can edit from the user view); within a single source the strongest
// permission is kept.
function buildAccessItems(
  direct: { resource: { id: string; name: string } | null; permission: string }[],
  group: { resource: { id: string; name: string } | null; permission: string }[],
  rank: Record<string, number>,
): AccessItem[] {
  const byId = new Map<string, AccessItem>();
  const consider = (
    entries: { resource: { id: string; name: string } | null; permission: string }[],
    source: AccessItem["source"],
  ) => {
    for (const entry of entries) {
      const resource = entry.resource;
      if (!resource) continue;
      const existing = byId.get(resource.id);
      if (!existing) {
        byId.set(resource.id, { id: resource.id, name: resource.name, permission: entry.permission, source });
        continue;
      }
      if (existing.source === "group" && source === "direct") {
        byId.set(resource.id, { id: resource.id, name: resource.name, permission: entry.permission, source });
        continue;
      }
      if (existing.source === source && (rank[entry.permission] ?? 0) > (rank[existing.permission] ?? 0)) {
        existing.permission = entry.permission;
      }
    }
  };
  consider(direct, "direct");
  consider(group, "group");
  return [...byId.values()].sort((itemA, itemB) => itemA.name.localeCompare(itemB.name));
}

export const userRouter = createTRPCRouter({
  initUser: onboardingProcedure
    .requiresStep("user")
    .input(userInitSchema)
    .mutation(async ({ ctx, input }) => {
      throwIfCredentialsDisabled();

      const maxPosition = await getMaxGroupPositionAsync(ctx.db);
      const userId = await createUserAsync(ctx.db, input);
      const groupId = createId();
      await ctx.db.insert(groups).values({
        id: groupId,
        name: credentialsAdminGroup,
        ownerId: userId,
        position: maxPosition + 1,
      });
      await ctx.db.insert(groupPermissions).values({
        groupId,
        permission: "admin",
      });
      await ctx.db.insert(groupMembers).values({
        groupId,
        userId,
      });
      await nextOnboardingStepAsync(ctx.db, undefined);
    }),
  register: publicProcedure
    .input(userRegistrationApiSchema)
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      throwIfCredentialsDisabled();
      const inviteWhere = and(eq(invites.id, input.inviteId), eq(invites.token, input.token));
      const dbInvite = await ctx.db.query.invites.findFirst({
        columns: {
          id: true,
          expirationDate: true,
        },
        where: inviteWhere,
      });

      if (!dbInvite || dbInvite.expirationDate < new Date()) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Invalid invite",
        });
      }

      await checkUsernameAlreadyTakenAndThrowAsync(ctx.db, "credentials", input.username);

      const hashedPassword = await hashPasswordAsync(input.password);

      const userId = createId();
      const user = {
        id: userId,
        name: input.username,
        password: hashedPassword,
      };

      await handleTransactionsAsync(ctx.db, {
        async handleAsync(db, schema) {
          await db.transaction(async (trx) => {
            await trx.insert(schema.users).values(user);

            // Delete invite as it's used
            const queryResult = (await trx.delete(schema.invites).where(inviteWhere)) as
              | QueryResult
              | MySqlRawQueryResult;
            let count: number;
            if (Array.isArray(queryResult)) {
              count = queryResult[0].affectedRows;
            } else {
              count = queryResult.rowCount ?? 0;
            }
            if (count === 0) {
              throw new TRPCError({
                code: "FORBIDDEN",
                message: "Invalid invite",
              });
            }
          });
        },
        handleSync(db) {
          db.transaction((trx) => {
            trx.insert(users).values(user).run();
            // Delete invite as it's used
            const result = trx.delete(invites).where(inviteWhere).run();

            if (result.changes === 0) {
              throw new TRPCError({
                code: "FORBIDDEN",
                message: "Invalid invite",
              });
            }
          });
        },
      });
    }),
  create: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users",
        operationId: "create_user",
        summary: "Create a person with a password.",
        tags: ["users"],
        protect: true,
      },
      mcp: {
        enabled: true,
        description:
          "Create a new user account (admin only). REQUIRED: username (string), password (string), confirmPassword (must match password). OPTIONAL: email (string or null)",
      },
    })
    .input(convertIntersectionToZodObject(userCreateSchema))
    .output(z.void())
    .mutation(async ({ ctx, input }) => {
      throwIfCredentialsDisabled();
      await checkUsernameAlreadyTakenAndThrowAsync(ctx.db, "credentials", input.username);

      // Privilege-escalation guard (BEFORE creating anything so a rejected
      // attempt leaves no orphan account): a new user inherits the permissions
      // of every group they are placed in. Reject if any target group holds a
      // permission - or an implied child - the caller does not itself hold.
      // Mirrors the scope guard in apiKeys.create / group.addMember.
      if (input.groupIds.length >= 1) {
        const targetGroups = await ctx.db.query.groups.findMany({
          where: inArray(groups.id, input.groupIds),
          with: { permissions: { columns: { permission: true } } },
        });
        const callerPermissionSet = new Set(ctx.session.user.permissions);
        const grantedPermissions = getPermissionsWithChildren(
          targetGroups.flatMap((group) => group.permissions.map(({ permission }) => permission)),
        );
        const escalating = grantedPermissions.filter((permission) => !callerPermissionSet.has(permission));
        if (escalating.length > 0) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: `Cannot assign a group with permissions you do not have: ${escalating.join(", ")}`,
          });
        }
      }

      const userId = await createUserAsync(ctx.db, input);

      if (input.groupIds.length >= 1) {
        await ctx.db.insert(groupMembers).values(input.groupIds.map((groupId) => ({ groupId, userId })));
      }
    }),
  setProfileImage: protectedProcedure
    .output(z.void())
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/users/profileImage",
        operationId: "set_user_picture",
        summary: "Set or clear the picture of a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .input(
      z.object({
        userId: z.string(),
        image: z
          .string()
          .regex(/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9/+]+=*$/g)
          .max(350000) // approximately 256KB in base64 (256 * 1024 * 4 / 3 + prefixes)
          .nullable(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Only admins can change other users profile images
      if (ctx.session.user.id !== input.userId && !ctx.session.user.permissions.includes("other-manage-users")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to change other users profile images",
        });
      }

      const user = await ctx.db.query.users.findFirst({
        columns: {
          id: true,
          image: true,
          provider: true,
        },
        where: eq(users.id, input.userId),
      });

      if (!user) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      await ctx.db
        .update(users)
        .set({
          image: input.image,
        })
        .where(eq(users.id, input.userId));
    }),
  getAll: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.void())
    .output(
      z.array(
        selectUserSchema.pick({
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
        }),
      ),
    )
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users",
        operationId: "list_users",
        summary: "List every person.",
        tags: ["users"],
        protect: true,
      },
      mcp: { enabled: true, description: "List all users (admin only)" },
    })
    .query(({ ctx }) => {
      return ctx.db.query.users.findMany({
        columns: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
        },
      });
    }),
  // Is protected because also used in board access / integration access forms
  selectable: protectedProcedure
    .input(z.object({ providers: z.array(z.enum(supportedAuthProviders)).optional() }).optional())
    .output(
      z.array(
        selectUserSchema.pick({
          id: true,
          name: true,
          image: true,
          email: true,
        }),
      ),
    )
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users/selectable",
        operationId: "list_selectable_users",
        summary: "List the id and name of the people you can pick from.",
        tags: ["users"],
        protect: true,
      },
    })
    .query(({ ctx, input }) => {
      return ctx.db.query.users.findMany({
        columns: {
          id: true,
          name: true,
          image: true,
          email: true,
        },
        where: (() => {
          // users.provider namespaces DB OIDC providers to "oidc-<key>", so a
          // request to filter by the "oidc" class must match every "oidc-%"
          // (plus any legacy exact "oidc"), not just the literal.
          const requested = input?.providers;
          if (!requested || requested.length === 0) return undefined;
          const exact = requested.filter((provider) => provider !== "oidc");
          const exactClause = exact.length > 0 ? inArray(users.provider, exact) : undefined;
          const oidcClause = requested.includes("oidc") ? like(users.provider, "oidc%") : undefined;
          if (exactClause && oidcClause) return or(exactClause, oidcClause);
          return exactClause ?? oidcClause;
        })(),
      });
    }),
  search: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(
      z.object({
        query: z.string(),
        limit: z.number().min(1).max(100).default(10),
      }),
    )
    .output(
      z.array(
        selectUserSchema.pick({
          id: true,
          name: true,
          image: true,
          email: true,
        }),
      ),
    )
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/search",
        operationId: "search_users",
        summary: "Find people by name.",
        tags: ["users"],
        protect: true,
      },
    })
    .query(async ({ input, ctx }) => {
      const dbUsers = await ctx.db.query.users.findMany({
        columns: {
          id: true,
          name: true,
          image: true,
          email: true,
        },
        where: likeInsensitive(users.name, input.query),
        limit: input.limit,
      });
      return dbUsers.map((user) => ({
        id: user.id,
        name: user.name ?? "",
        image: user.image,
        email: user.email,
      }));
    }),
  getCurrent: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users/me",
        operationId: "get_current_user",
        summary: "Show who you are signed in as and which permissions you hold.",
        tags: ["users"],
        protect: true,
      },
    })
    .output(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        permissions: z.array(z.enum(groupPermissionKeys)),
      }),
    )
    .query(({ ctx }) => ({
      id: ctx.session.user.id,
      name: ctx.session.user.name ?? null,
      email: ctx.session.user.email ?? null,
      permissions: ctx.session.user.permissions,
    })),
  getById: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .output(
      selectUserSchema.pick({
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        image: true,
        provider: true,
        homeBoardId: true,
        mobileHomeBoardId: true,
        firstDayOfWeek: true,
        pingIconsEnabled: true,
        enableRightClickOnWidgets: true,
        defaultSearchEngineId: true,
        openSearchInNewTab: true,
        ddgBangs: true,
        completedManageTour: true,
        completedBoardTour: true,
      }),
    )
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users/{userId}",
        operationId: "get_user",
        summary: "Show one person with their profile and preferences.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
      mcp: { enabled: true, description: "Get user details by user ID. REQUIRED: userId (string)" },
    })
    .query(async ({ input, ctx }) => {
      // Only admins can view other users details
      if (ctx.session.user.id !== input.userId && !ctx.session.user.permissions.includes("other-manage-users")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to view other users details",
        });
      }
      const user = await ctx.db.query.users.findFirst({
        columns: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
          provider: true,
          homeBoardId: true,
          mobileHomeBoardId: true,
          firstDayOfWeek: true,
          pingIconsEnabled: true,
          enableRightClickOnWidgets: true,
          defaultSearchEngineId: true,
          openSearchInNewTab: true,
          ddgBangs: true,
          completedManageTour: true,
          completedBoardTour: true,
        },
        where: eq(users.id, input.userId),
      });

      if (!user) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      return user;
    }),
  editProfile: protectedProcedure
    .input(userEditProfileSchema)
    .output(z.void())
    .meta({
      openapi: {
        method: "PUT",
        path: "/api/v1/users/profile",
        operationId: "update_user_profile",
        summary: "Change the name and email address of a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .mutation(async ({ input, ctx }) => {
      // Only admins can view other users details
      if (ctx.session.user.id !== input.id && !ctx.session.user.permissions.includes("other-manage-users")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to edit other users details",
        });
      }

      const user = await ctx.db.query.users.findFirst({
        columns: { email: true, provider: true },
        where: eq(users.id, input.id),
      });

      if (!user) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      if (user.provider !== "credentials") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Username and email can not be changed for users with external providers",
        });
      }

      await checkUsernameAlreadyTakenAndThrowAsync(ctx.db, "credentials", input.name, input.id);

      const emailDirty = input.email && user.email !== input.email;
      await ctx.db
        .update(users)
        .set({
          name: input.name,
          email: emailDirty === true ? input.email : undefined,
          emailVerified: emailDirty === true ? null : undefined,
        })
        .where(eq(users.id, input.id));
    }),
  delete: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .output(z.void())
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/users/{userId}",
        operationId: "delete_user",
        summary: "Delete a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
      confirm: "Delete this person with their keys and access?",
      mcp: { enabled: true, description: "Delete a user by ID. REQUIRED: userId (string)" },
    })
    .mutation(async ({ input, ctx }) => {
      // Only admins and user itself can delete a user
      if (ctx.session.user.id !== input.userId && !ctx.session.user.permissions.includes("other-manage-users")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to delete other users",
        });
      }

      await ctx.db.delete(users).where(eq(users.id, input.userId));
    }),
  changePassword: protectedProcedure
    .input(convertIntersectionToZodObject(userChangePasswordApiSchema))
    .output(z.void())
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/{userId}/changePassword",
        operationId: "set_user_password",
        summary: "Change the password of a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
      confirm: "Change this password? The old one stops working.",
    })
    .mutation(async ({ ctx, input }) => {
      const user = ctx.session.user;
      // Only admins can change other users' passwords
      if (!user.permissions.includes("other-manage-users") && user.id !== input.userId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      const dbUser = await ctx.db.query.users.findFirst({
        columns: {
          id: true,
          password: true,
          provider: true,
        },
        where: eq(users.id, input.userId),
      });

      if (!dbUser) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      if (dbUser.provider !== "credentials") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Password can not be changed for users with external providers",
        });
      }

      // Admins can change the password of other users without providing the previous password
      const isPreviousPasswordRequired = ctx.session.user.id === input.userId;

      logger.info("Changing user password", {
        actorId: ctx.session.user.id,
        targetUserId: input.userId,
        previousPasswordRequired: isPreviousPasswordRequired,
      });

      if (isPreviousPasswordRequired) {
        const isValid = await comparePasswordsAsync(input.previousPassword, dbUser.password ?? "");

        if (!isValid) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Invalid password",
          });
        }
      }

      const hashedPassword = await hashPasswordAsync(input.password);
      await ctx.db
        .update(users)
        .set({
          password: hashedPassword,
        })
        .where(eq(users.id, input.userId));
    }),
  changeHomeBoards: protectedProcedure
    .input(convertIntersectionToZodObject(userChangeHomeBoardsSchema.and(z.object({ userId: z.string() }))))
    .output(z.void())
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/changeHome",
        operationId: "set_user_home_boards",
        summary: "Set the home boards of a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .mutation(async ({ input, ctx }) => {
      const user = ctx.session.user;
      // Only admins can change other users passwords
      if (!user.permissions.includes("other-manage-users") && user.id !== input.userId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      const dbUser = await ctx.db.query.users.findFirst({
        columns: {
          id: true,
        },
        where: eq(users.id, input.userId),
      });

      if (!dbUser) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      // Only allow user to select boards they have access to
      if (input.homeBoardId) {
        await throwIfBoardActionForbiddenAsync(ctx, eq(boards.id, input.homeBoardId), "view");
      }
      if (input.mobileHomeBoardId) {
        await throwIfBoardActionForbiddenAsync(ctx, eq(boards.id, input.mobileHomeBoardId), "view");
      }

      await ctx.db
        .update(users)
        .set({
          homeBoardId: input.homeBoardId,
          mobileHomeBoardId: input.mobileHomeBoardId,
        })
        .where(eq(users.id, input.userId));
    }),
  changeSearchPreferences: protectedProcedure
    .input(convertIntersectionToZodObject(changeSearchPreferencesInputSchema))
    .output(z.void())
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/search-preferences",
        operationId: "update_user_search_preferences",
        summary: "Change the search preferences of a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .mutation(async ({ input, ctx }) => {
      await changeSearchPreferencesAsync(ctx.db, ctx.session, input);
    }),
  changeColorScheme: protectedProcedure
    .input(userChangeColorSchemeSchema)
    .output(z.void())
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/changeScheme",
        operationId: "set_color_scheme",
        summary: "Switch your own account between light and dark.",
        tags: ["users"],
        protect: true,
      },
    })
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .update(users)
        .set({
          colorScheme: input.colorScheme,
        })
        .where(eq(users.id, ctx.session.user.id));
    }),
  changeEnableRightClickOnWidgets: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/right-click-widgets",
        operationId: "set_right_click_on_widgets",
        summary: "Turn the right-click menu on widgets on or off for a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .input(convertIntersectionToZodObject(userEnableRightClickOnWidgetsSchema.and(byIdSchema)))
    .output(z.void())
    .mutation(async ({ input, ctx }) => {
      if (!ctx.session.user.permissions.includes("other-manage-users") && ctx.session.user.id !== input.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      await ctx.db
        .update(users)
        .set({
          enableRightClickOnWidgets: input.enableRightClickOnWidgets,
        })
        .where(eq(users.id, input.id));
    }),
  changePingIconsEnabled: protectedProcedure
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/ping-icons",
        operationId: "set_ping_icons",
        summary: "Turn status icons on or off for a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .input(convertIntersectionToZodObject(userPingIconsEnabledSchema.and(byIdSchema)))
    .output(z.void())
    .mutation(async ({ input, ctx }) => {
      // Only admins can change other users ping icons enabled
      if (!ctx.session.user.permissions.includes("other-manage-users") && ctx.session.user.id !== input.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      await ctx.db
        .update(users)
        .set({
          pingIconsEnabled: input.pingIconsEnabled,
        })
        .where(eq(users.id, input.id));
    }),
  changeFirstDayOfWeek: protectedProcedure
    .input(convertIntersectionToZodObject(userFirstDayOfWeekSchema.and(byIdSchema)))
    .output(z.void())
    .meta({
      openapi: {
        method: "PATCH",
        path: "/api/v1/users/firstDayOfWeek",
        operationId: "set_first_day_of_week",
        summary: "Set the day the week starts on for a person.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
    })
    .mutation(async ({ input, ctx }) => {
      // Only admins can change other users first day of week
      if (!ctx.session.user.permissions.includes("other-manage-users") && ctx.session.user.id !== input.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      const dbUser = await ctx.db.query.users.findFirst({
        columns: {
          id: true,
        },
        where: eq(users.id, input.id),
      });

      if (!dbUser) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "User not found",
        });
      }

      await ctx.db
        .update(users)
        .set({
          firstDayOfWeek: input.firstDayOfWeek,
        })
        .where(eq(users.id, input.id));
    }),
  completeTour: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/me/tours/complete",
        operationId: "complete_tour",
        summary: "Mark a guided tour as finished for your own account.",
        tags: ["users"],
        protect: true,
      },
    })
    .input(z.object({ tour: z.enum(["manage", "board"]) }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      const columnByTour = {
        manage: { completedManageTour: true },
        board: { completedBoardTour: true },
      } as const;

      await ctx.db.update(users).set(columnByTour[input.tour]).where(eq(users.id, ctx.session.user.id));
    }),
  resetTours: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/me/tours/reset",
        operationId: "reset_tours",
        summary: "Show the guided tours again for your own account.",
        tags: ["users"],
        protect: true,
      },
    })
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx }) => {
      await ctx.db
        .update(users)
        .set({
          completedManageTour: false,
          completedBoardTour: false,
        })
        .where(eq(users.id, ctx.session.user.id));
    }),
  getTourStatus: protectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users/me/tours",
        operationId: "get_tour_status",
        summary: "Show which guided tours your own account has finished.",
        tags: ["users"],
        protect: true,
      },
    })
    .output(documentedOutput(getTourStatusOutput))
    .query(async ({ ctx }) => {
      if (isDemoMode) {
        return {
          completedManageTour: true,
          completedBoardTour: true,
        };
      }

      const user = await ctx.db.query.users.findFirst({
        columns: {
          completedManageTour: true,
          completedBoardTour: true,
        },
        where: eq(users.id, ctx.session.user.id),
      });

      return {
        completedManageTour: user?.completedManageTour ?? false,
        completedBoardTour: user?.completedBoardTour ?? false,
      };
    }),
  // Inverse of the per-resource access panels: every app, board and
  // integration a single user can reach, split into direct (per-user) and
  // group-inherited grants.
  getAccessById: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .output(userAccessOutputSchema)
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/users/{userId}/access",
        operationId: "get_user_access",
        summary: "Show the apps, boards and integrations a person can reach.",
        tags: ["users"],
        protect: true,
      },
      access: "Your own account, or other-manage-users for another account.",
      mcp: {
        enabled: true,
        description:
          "List every app, board and integration a user can access. REQUIRED: userId (string). Each entry is tagged source 'direct' (granted to the user) or 'group' (inherited via group membership, read-only)",
      },
    })
    .query(async ({ input, ctx }) => {
      // Only admins (or the user themselves) may view a user's access map.
      if (ctx.session.user.id !== input.userId && !ctx.session.user.permissions.includes("other-manage-users")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to view other users access",
        });
      }

      const memberships = await ctx.db.query.groupMembers.findMany({
        where: eq(groupMembers.userId, input.userId),
        columns: { groupId: true },
      });
      const groupIds = memberships.map((membership) => membership.groupId);

      const [directApps, directBoards, directIntegrations] = await Promise.all([
        ctx.db.query.appUserPermissions.findMany({
          where: eq(appUserPermissions.userId, input.userId),
          with: { app: { columns: { id: true, name: true } } },
        }),
        ctx.db.query.boardUserPermissions.findMany({
          where: eq(boardUserPermissions.userId, input.userId),
          with: { board: { columns: { id: true, name: true } } },
        }),
        ctx.db.query.integrationUserPermissions.findMany({
          where: eq(integrationUserPermissions.userId, input.userId),
          with: { integration: { columns: { id: true, name: true } } },
        }),
      ]);

      const groupApps =
        groupIds.length === 0
          ? []
          : await ctx.db.query.appGroupPermissions.findMany({
              where: inArray(appGroupPermissions.groupId, groupIds),
              with: { app: { columns: { id: true, name: true } } },
            });
      const groupBoards =
        groupIds.length === 0
          ? []
          : await ctx.db.query.boardGroupPermissions.findMany({
              where: inArray(boardGroupPermissions.groupId, groupIds),
              with: { board: { columns: { id: true, name: true } } },
            });
      const groupIntegrations =
        groupIds.length === 0
          ? []
          : await ctx.db.query.integrationGroupPermissions.findMany({
              where: inArray(integrationGroupPermissions.groupId, groupIds),
              with: { integration: { columns: { id: true, name: true } } },
            });

      return {
        apps: buildAccessItems(
          directApps.map((row) => ({ resource: row.app, permission: row.permission })),
          groupApps.map((row) => ({ resource: row.app, permission: row.permission })),
          appPermissionRank,
        ),
        boards: buildAccessItems(
          directBoards.map((row) => ({ resource: row.board, permission: row.permission })),
          groupBoards.map((row) => ({ resource: row.board, permission: row.permission })),
          boardPermissionRank,
        ),
        integrations: buildAccessItems(
          directIntegrations.map((row) => ({ resource: row.integration, permission: row.permission })),
          groupIntegrations.map((row) => ({ resource: row.integration, permission: row.permission })),
          integrationPermissionRank,
        ),
      };
    }),
  // Per-(user, app) grant. Non-destructive: only the target pair is rewritten,
  // so other users' grants for this app are untouched.
  grantAppToUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), appId: z.string(), permission: z.enum(appPermissions) }))
    .output(z.void())
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/{userId}/access/apps",
        operationId: "grant_app_to_user",
        summary: "Give a person access to an app.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the app.",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfAppActionForbiddenAsync(ctx, eq(apps.id, input.appId), "full");
      await ctx.db
        .delete(appUserPermissions)
        .where(and(eq(appUserPermissions.appId, input.appId), eq(appUserPermissions.userId, input.userId)));
      await ctx.db.insert(appUserPermissions).values({
        appId: input.appId,
        userId: input.userId,
        permission: input.permission,
      });
    }),
  revokeAppFromUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), appId: z.string() }))
    .output(z.void())
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/users/{userId}/access/apps/{appId}",
        operationId: "revoke_app_from_user",
        summary: "Take away a person's own access to an app.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the app.",
      confirm: "Take away this person's access to the app?",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfAppActionForbiddenAsync(ctx, eq(apps.id, input.appId), "full");
      await ctx.db
        .delete(appUserPermissions)
        .where(and(eq(appUserPermissions.appId, input.appId), eq(appUserPermissions.userId, input.userId)));
    }),
  grantBoardToUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), boardId: z.string(), permission: z.enum(boardPermissions) }))
    .output(z.void())
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/{userId}/access/boards",
        operationId: "grant_board_to_user",
        summary: "Give a person access to a board.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the board.",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfBoardActionForbiddenAsync(ctx, eq(boards.id, input.boardId), "full");
      await ctx.db
        .delete(boardUserPermissions)
        .where(and(eq(boardUserPermissions.boardId, input.boardId), eq(boardUserPermissions.userId, input.userId)));
      await ctx.db.insert(boardUserPermissions).values({
        boardId: input.boardId,
        userId: input.userId,
        permission: input.permission,
      });
    }),
  revokeBoardFromUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), boardId: z.string() }))
    .output(z.void())
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/users/{userId}/access/boards/{boardId}",
        operationId: "revoke_board_from_user",
        summary: "Take away a person's own access to a board.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the board.",
      confirm: "Take away this person's access to the board?",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfBoardActionForbiddenAsync(ctx, eq(boards.id, input.boardId), "full");
      await ctx.db
        .delete(boardUserPermissions)
        .where(and(eq(boardUserPermissions.boardId, input.boardId), eq(boardUserPermissions.userId, input.userId)));
    }),
  grantIntegrationToUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), integrationId: z.string(), permission: z.enum(integrationPermissions) }))
    .output(z.void())
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/users/{userId}/access/integrations",
        operationId: "grant_integration_to_user",
        summary: "Give a person access to an integration.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the integration.",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfIntegrationActionForbiddenAsync(ctx, eq(integrations.id, input.integrationId), "full");
      await ctx.db
        .delete(integrationUserPermissions)
        .where(
          and(
            eq(integrationUserPermissions.integrationId, input.integrationId),
            eq(integrationUserPermissions.userId, input.userId),
          ),
        );
      await ctx.db.insert(integrationUserPermissions).values({
        integrationId: input.integrationId,
        userId: input.userId,
        permission: input.permission,
      });
    }),
  revokeIntegrationFromUser: permissionRequiredProcedure
    .requiresPermission("other-manage-users")
    .input(z.object({ userId: z.string(), integrationId: z.string() }))
    .output(z.void())
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/users/{userId}/access/integrations/{integrationId}",
        operationId: "revoke_integration_from_user",
        summary: "Take away a person's own access to an integration.",
        tags: ["users"],
        protect: true,
      },
      access: "other-manage-users, and full access to the integration.",
      confirm: "Take away this person's access to the integration?",
    })
    .mutation(async ({ input, ctx }) => {
      await throwIfIntegrationActionForbiddenAsync(ctx, eq(integrations.id, input.integrationId), "full");
      await ctx.db
        .delete(integrationUserPermissions)
        .where(
          and(
            eq(integrationUserPermissions.integrationId, input.integrationId),
            eq(integrationUserPermissions.userId, input.userId),
          ),
        );
    }),
});

const createUserAsync = async (db: Database, input: Omit<z.infer<typeof userBaseCreateSchema>, "groupIds">) => {
  const hashedPassword = await hashPasswordAsync(input.password);

  const userId = createId();
  await db.insert(users).values({
    id: userId,
    name: input.username,
    email: input.email,
    password: hashedPassword,
  });
  return userId;
};

const checkUsernameAlreadyTakenAndThrowAsync = async (
  db: Database,
  provider: SupportedAuthProvider,
  username: string,
  ignoreId?: string,
) => {
  const user = await db.query.users.findFirst({
    where: and(eq(users.name, username), eq(users.provider, provider)),
  });

  if (!user) return;
  if (ignoreId && user.id === ignoreId) return;

  throw new TRPCError({
    code: "CONFLICT",
    message: "Username already taken",
  });
};
