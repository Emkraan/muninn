import { z } from "zod/v4";

import { groupPermissionKeys, integrationKinds, integrationPermissions } from "@homarr/definitions";

export const getKindsOutput = z.array(
  z.object({
    kind: z.enum(integrationKinds),
    name: z.enum([
      "SABnzbd",
      "NZBGet",
      "Deluge",
      "Transmission",
      "qBittorrent",
      "Aria2",
      "Slskd",
      "Sonarr",
      "Radarr",
      "Lidarr",
      "Readarr",
      "Prowlarr",
      "Bazarr",
      "Jellyfin",
      "Emby",
      "Plex",
      "Jellyseerr",
      "Seerr",
      "Overseerr",
      "Pi-hole",
      "AdGuard Home",
      "Technitium DNS",
      "Home Assistant",
      "OpenMediaVault",
      "Dash.",
      "Glances",
      "Tdarr",
      "Proxmox",
      "Nextcloud",
      "Unifi Controller",
      "OPNsense",
      "ntfy",
      "Gotify",
      "iCal",
      "Anchor",
      "TrueNAS",
      "Synology DiskStation",
      "Unraid",
      "Coolify",
      "Immich",
      "Paperless-ngx",
      "PatchMon",
      "Tracearr",
      "Speedtest Tracker",
      "Uptime Kuma",
      "Audiobookshelf",
      "Navidrome",
      "Umami",
      "PeaNUT",
      "Beszel",
      "Gluetun",
      "Traefik",
      "ArchiveTeam Warrior",
      "Mock",
    ]),
    category: z.union([
      z.tuple([z.literal("downloadClient"), z.literal("usenet")]),
      z.tuple([z.literal("downloadClient"), z.literal("torrent")]),
      z.tuple([z.literal("downloadClient"), z.literal("torrent"), z.literal("miscellaneous")]),
      z.tuple([z.literal("downloadClient"), z.literal("miscellaneous")]),
      z.tuple([z.literal("calendar"), z.literal("mediaOrganizer")]),
      z.tuple([z.literal("calendar")]),
      z.tuple([z.literal("indexerManager")]),
      z.tuple([z.literal("subtitleManager")]),
      z.tuple([z.literal("mediaService"), z.literal("mediaRelease")]),
      z.tuple([z.literal("mediaSearch"), z.literal("mediaRequest"), z.literal("search")]),
      z.tuple([z.literal("dnsHole")]),
      z.tuple([z.literal("smartHomeServer"), z.literal("calendar")]),
      z.tuple([z.literal("healthMonitoring")]),
      z.tuple([z.literal("mediaTranscoding")]),
      z.tuple([z.literal("calendar"), z.literal("notifications")]),
      z.tuple([z.literal("networkController")]),
      z.tuple([z.literal("firewall")]),
      z.tuple([z.literal("notifications")]),
      z.tuple([z.literal("notes")]),
      z.tuple([z.literal("photoService")]),
      z.tuple([z.literal("documents")]),
      z.tuple([z.literal("mediaMonitoring")]),
      z.tuple([z.literal("speedtest")]),
      z.tuple([z.literal("uptimeMonitoring")]),
      z.tuple([z.literal("mediaLibrary")]),
      z.tuple([z.literal("analytics")]),
      z.tuple([z.literal("ups")]),
      z.tuple([z.literal("vpn")]),
      z.tuple([z.literal("reverseProxy")]),
      z.tuple([z.literal("archiving")]),
      z.tuple([
        z.literal("calendar"),
        z.literal("dnsHole"),
        z.literal("downloadClient"),
        z.literal("healthMonitoring"),
        z.literal("indexerManager"),
        z.literal("mediaRelease"),
        z.literal("mediaRequest"),
        z.literal("mediaService"),
        z.literal("mediaTranscoding"),
        z.literal("networkController"),
        z.literal("notifications"),
        z.literal("smartHomeServer"),
        z.literal("ups"),
        z.literal("uptimeMonitoring"),
        z.literal("mediaOrganizer"),
      ]),
    ]),
    requiredSecrets: z.union([
      z.tuple([z.tuple([z.literal("apiKey")])]),
      z.tuple([z.tuple([z.literal("username"), z.literal("password")])]),
      z.tuple([z.tuple([z.literal("password")])]),
      z.tuple([z.tuple([z.literal("apiKey")]), z.tuple([z.literal("username"), z.literal("password")])]),
      z.tuple([z.tuple([]), z.tuple([z.literal("apiKey")])]),
      z.tuple([z.tuple([z.literal("username"), z.literal("password")]), z.tuple([z.literal("apiKey")])]),
      z.tuple([z.tuple([z.literal("apiKey")]), z.tuple([])]),
      z.tuple([z.tuple([])]),
      z.tuple([z.tuple([z.literal("username"), z.literal("tokenId"), z.literal("apiKey"), z.literal("realm")])]),
      z.tuple([z.tuple([z.literal("opnsenseApiKey"), z.literal("opnsenseApiSecret")])]),
      z.tuple([z.tuple([z.literal("topic")]), z.tuple([z.literal("topic"), z.literal("apiKey")])]),
      z.tuple([z.tuple([z.literal("url")])]),
      z.tuple([z.tuple([z.literal("patchmonApiKey"), z.literal("patchmonApiSecret")])]),
      z.tuple([
        z.tuple([]),
        z.tuple([z.literal("slug")]),
        z.tuple([z.literal("slug"), z.literal("apiKey")]),
        z.tuple([z.literal("apiKey")]),
      ]),
      z.tuple([z.tuple([z.literal("username"), z.literal("password")]), z.tuple([])]),
      z.tuple([z.tuple([z.literal("username"), z.literal("password")]), z.tuple([z.literal("apiKey")]), z.tuple([])]),
      z.tuple([z.tuple([]), z.tuple([z.literal("username"), z.literal("password")]), z.tuple([z.literal("apiKey")])]),
      z.tuple([z.tuple([]), z.tuple([z.literal("username"), z.literal("password")])]),
    ]),
  }),
);

export const allThatSupportSearchOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(integrationKinds),
    url: z.string(),
    permissions: z.object({ hasFullAccess: z.boolean(), hasInteractAccess: z.boolean(), hasUseAccess: z.boolean() }),
  }),
);

export const allOfGivenCategoryOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(integrationKinds),
    url: z.string(),
    permissions: z.object({ hasFullAccess: z.boolean(), hasInteractAccess: z.boolean(), hasUseAccess: z.boolean() }),
  }),
);

export const searchOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(integrationKinds),
    url: z.string(),
    permissions: z.object({ hasFullAccess: z.boolean(), hasInteractAccess: z.boolean(), hasUseAccess: z.boolean() }),
  }),
);

export const getIntegrationPermissionsOutput = z.object({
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
      permission: z.enum(integrationPermissions),
    }),
  ),
  groups: z.array(
    z.object({ group: z.object({ id: z.string(), name: z.string() }), permission: z.enum(integrationPermissions) }),
  ),
});

export const searchInIntegrationOutput = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    link: z.string(),
    image: z.string().optional(),
    text: z.string().optional(),
    type: z.enum(["tv", "movie", "person"]),
    inLibrary: z.boolean(),
    availability: z
      .enum([
        "unknown",
        "processing",
        "available",
        "partiallyAvailable",
        "requested",
        "pending",
        "deleted",
        "blacklisted",
      ])
      .optional(),
  }),
);

export const mediaRequestSearchTargetsOutput = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(integrationKinds),
    url: z.string(),
    permissions: z.object({ hasInteractAccess: z.boolean() }),
  }),
);

export const searchMediaRequestsOutput = z.array(
  z.object({
    integration: z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(integrationKinds),
      url: z.string(),
      permissions: z.object({ hasInteractAccess: z.boolean() }),
    }),
    id: z.number(),
    name: z.string(),
    link: z.string(),
    image: z.string().optional(),
    text: z.string().optional(),
    type: z.enum(["tv", "movie", "person"]),
    inLibrary: z.boolean(),
    availability: z
      .enum([
        "unknown",
        "processing",
        "available",
        "partiallyAvailable",
        "requested",
        "pending",
        "deleted",
        "blacklisted",
      ])
      .optional(),
  }),
);

export const getMediaRequestOptionsOutput = z.union([
  z.object({
    requestedSeasons: z.array(z.number()),
    id: z.number(),
    overview: z.string(),
    seasons: z.array(
      z.object({ id: z.number(), seasonNumber: z.number(), name: z.string(), episodeCount: z.number() }),
    ),
    numberOfSeasons: z.number(),
    posterPath: z.string(),
  }),
  z.object({ requestedSeasons: z.array(z.number()), id: z.number(), overview: z.string(), posterPath: z.string() }),
]);
