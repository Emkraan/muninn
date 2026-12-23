import { z } from "zod/v4";

import { widgetOptionsRecordSchema } from "@homarr/validation/any-value";

import { boardPermissions, groupPermissionKeys, widgetKinds } from "@homarr/definitions";

export const getPublicBoardsOutput = z.array(
  z.object({ id: z.string(), name: z.string(), logoImageUrl: z.string().nullable() }),
);

export const getBoardsForGroupOutput = z.array(
  z.object({ id: z.string(), name: z.string(), logoImageUrl: z.string().nullable() }),
);

export const searchOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    logoImageUrl: z.string().nullable(),
    permissions: z.object({ hasFullAccess: z.boolean(), hasChangeAccess: z.boolean(), hasViewAccess: z.boolean() }),
    isHome: z.boolean(),
    isMobileHome: z.boolean(),
  }),
);

export const getHomeBoardOutput = z.object({
  layouts: z.array(z.object({ id: z.string(), name: z.string(), columnCount: z.number(), breakpoint: z.number() })),
  sections: z.array(
    z.union([
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.literal("category"),
        yOffset: z.number(),
        xOffset: z.number(),
        collapsed: z.boolean(),
      }),
      z.object({ id: z.string(), kind: z.literal("empty"), yOffset: z.number(), xOffset: z.number() }),
      z.object({
        id: z.string(),
        kind: z.literal("dynamic"),
        options: z.object({ title: z.string(), customCssClasses: z.array(z.string()), borderColor: z.string() }),
        layouts: z.array(
          z.object({
            layoutId: z.string(),
            yOffset: z.number(),
            xOffset: z.number(),
            width: z.number(),
            height: z.number(),
            parentSectionId: z.string(),
          }),
        ),
      }),
    ]),
  ),
  items: z.array(
    z.object({
      kind: z.enum(widgetKinds),
      options: widgetOptionsRecordSchema,
      id: z.string(),
      layouts: z.array(
        z.object({
          layoutId: z.string(),
          yOffset: z.number(),
          xOffset: z.number(),
          width: z.number(),
          height: z.number(),
          sectionId: z.string(),
        }),
      ),
      integrationIds: z.array(z.string()),
      advancedOptions: z.object({
        title: z.string().nullable(),
        customCssClasses: z.array(z.string()),
        borderColor: z.string(),
      }),
    }),
  ),
  id: z.string(),
  name: z.string(),
  version: z.number(),
  isPublic: z.boolean(),
  creatorId: z.string().nullable(),
  pageTitle: z.string().nullable(),
  metaTitle: z.string().nullable(),
  logoImageUrl: z.string().nullable(),
  faviconImageUrl: z.string().nullable(),
  backgroundImageUrl: z.string().nullable(),
  backgroundImageAttachment: z.enum(["fixed", "scroll"]),
  backgroundImageRepeat: z.enum(["repeat", "repeat-x", "repeat-y", "no-repeat"]),
  backgroundImageSize: z.enum(["cover", "contain"]),
  primaryColor: z.string(),
  secondaryColor: z.string(),
  opacity: z.number(),
  customCss: z.string().nullable(),
  iconColor: z.string().nullable(),
  itemRadius: z.enum(["xs", "sm", "md", "lg", "xl"]),
  disableStatus: z.boolean(),
  groupPermissions: z.array(
    z.object({ groupId: z.string(), permission: z.enum(boardPermissions), boardId: z.string() }),
  ),
  creator: z
    .object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable(), image: z.string().nullable() })
    .nullable(),
  userPermissions: z.array(z.object({ permission: z.enum(boardPermissions) })),
});

export const getBoardByNameOutput = z.object({
  layouts: z.array(z.object({ id: z.string(), name: z.string(), columnCount: z.number(), breakpoint: z.number() })),
  sections: z.array(
    z.union([
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.literal("category"),
        yOffset: z.number(),
        xOffset: z.number(),
        collapsed: z.boolean(),
      }),
      z.object({ id: z.string(), kind: z.literal("empty"), yOffset: z.number(), xOffset: z.number() }),
      z.object({
        id: z.string(),
        kind: z.literal("dynamic"),
        options: z.object({ title: z.string(), customCssClasses: z.array(z.string()), borderColor: z.string() }),
        layouts: z.array(
          z.object({
            layoutId: z.string(),
            yOffset: z.number(),
            xOffset: z.number(),
            width: z.number(),
            height: z.number(),
            parentSectionId: z.string(),
          }),
        ),
      }),
    ]),
  ),
  items: z.array(
    z.object({
      kind: z.enum(widgetKinds),
      options: widgetOptionsRecordSchema,
      id: z.string(),
      layouts: z.array(
        z.object({
          layoutId: z.string(),
          yOffset: z.number(),
          xOffset: z.number(),
          width: z.number(),
          height: z.number(),
          sectionId: z.string(),
        }),
      ),
      integrationIds: z.array(z.string()),
      advancedOptions: z.object({
        title: z.string().nullable(),
        customCssClasses: z.array(z.string()),
        borderColor: z.string(),
      }),
    }),
  ),
  id: z.string(),
  name: z.string(),
  version: z.number(),
  isPublic: z.boolean(),
  creatorId: z.string().nullable(),
  pageTitle: z.string().nullable(),
  metaTitle: z.string().nullable(),
  logoImageUrl: z.string().nullable(),
  faviconImageUrl: z.string().nullable(),
  backgroundImageUrl: z.string().nullable(),
  backgroundImageAttachment: z.enum(["fixed", "scroll"]),
  backgroundImageRepeat: z.enum(["repeat", "repeat-x", "repeat-y", "no-repeat"]),
  backgroundImageSize: z.enum(["cover", "contain"]),
  primaryColor: z.string(),
  secondaryColor: z.string(),
  opacity: z.number(),
  customCss: z.string().nullable(),
  iconColor: z.string().nullable(),
  itemRadius: z.enum(["xs", "sm", "md", "lg", "xl"]),
  disableStatus: z.boolean(),
  groupPermissions: z.array(
    z.object({ groupId: z.string(), permission: z.enum(boardPermissions), boardId: z.string() }),
  ),
  creator: z
    .object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable(), image: z.string().nullable() })
    .nullable(),
  userPermissions: z.array(z.object({ permission: z.enum(boardPermissions) })),
});

export const getBoardPermissionsOutput = z.object({
  inherited: z.array(
    z.object({ permission: z.enum(groupPermissionKeys), group: z.object({ id: z.string(), name: z.string() }) }),
  ),
  users: z.array(
    z.object({
      user: z.object({
        id: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        image: z.string().nullable(),
      }),
      permission: z.enum(boardPermissions),
    }),
  ),
  groups: z.array(
    z.object({ group: z.object({ id: z.string(), name: z.string() }), permission: z.enum(boardPermissions) }),
  ),
});
