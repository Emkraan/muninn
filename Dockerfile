# syntax=docker/dockerfile:1.29

FROM node:24.24.0-alpine AS base

FROM base AS builder
WORKDIR /app
RUN apk add --no-cache libc6-compat curl bash && apk update

RUN corepack enable pnpm
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY patches ./patches
# Workaround for pnpm/pnpm#5268: pnpm fetch crashes when patchedDependencies
# are configured with nodeLinker: hoisted. The applyPatchToDir function tries
# to chdir into node_modules/<pkg> which doesn't exist during fetch (only the
# content-addressable store is populated). By temporarily switching to the
# isolated linker, patches apply inside the virtual store (node_modules/.pnpm/...)
# which IS created by pnpm fetch. The original hoisted linker is restored
# before the install step so the final node_modules layout stays flat.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store && \
    sed -i 's/nodeLinker: hoisted/nodeLinker: isolated/' pnpm-workspace.yaml && \
    pnpm fetch && \
    sed -i 's/nodeLinker: isolated/nodeLinker: hoisted/' pnpm-workspace.yaml

COPY . .
# pnpm 11.28+ asks for interactive confirmation before purging the node_modules
# written by the isolated-linker `pnpm fetch` step above (the fetch workaround
# flips the linker back to hoisted here). A Docker build has no TTY, so the
# prompt aborts with ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY. pnpm's
# documented answer is to run as CI; the build step below already declares the
# same value via ARG CI. ENV scope stays in this builder stage.
ENV CI=true
# Follow the pnpm fetch pattern from https://pnpm.io/cli/fetch
# --frozen-lockfile is omitted as recommended by the pnpm fetch docs; note that
# CI=true makes pnpm default frozen-lockfile to true, which is the stricter,
# CI-appropriate behavior while keeping the flag omitted as the docs advise.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --recursive

ARG SKIP_ENV_VALIDATION='true'
ARG CI='true'
ARG DISABLE_REDIS_LOGS='true'
ARG TARGETPLATFORM

RUN --mount=type=secret,id=TURBO_API,env=TURBO_API \
    --mount=type=secret,id=TURBO_TEAM,env=TURBO_TEAM \
    --mount=type=secret,id=TURBO_TOKEN,env=TURBO_TOKEN \
    --mount=type=secret,id=TURBO_REMOTE_CACHE_SIGNATURE_KEY,env=TURBO_REMOTE_CACHE_SIGNATURE_KEY \
    TURBO_PLATFORM="${TARGETPLATFORM:-linux/amd64}" pnpm build

FROM base AS runner
WORKDIR /app

# gettext is required for envsubst, openssl for generating AUTH_SECRET, su-exec for running application as non-root
RUN apk upgrade --no-cache && apk add --no-cache redis nginx bash gettext su-exec openssl
# The app runs with node alone. npm, corepack and yarn only install packages, and the ones they
# bring have known vulnerabilities that no rebuild of the base image fixes.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN mkdir /appdata
VOLUME /appdata

# Enable the muninn CLI, keeping a homarr alias for operators migrating from upstream
COPY --from=builder /app/packages/cli/cli.cjs /app/apps/cli/cli.cjs
RUN echo $'#!/bin/bash\ncd /app/apps/cli && node ./cli.cjs "$@"' > /usr/bin/muninn
RUN chmod +x /usr/bin/muninn && ln -sf /usr/bin/muninn /usr/bin/homarr

# Don't run production as root
RUN mkdir -p /var/cache/nginx && \
    mkdir -p /var/log/nginx && \
    mkdir -p /var/lib/nginx && \
    touch /run/nginx/nginx.pid && \
    mkdir -p /etc/nginx/templates /etc/nginx/ssl/certs

COPY --from=builder /app/apps/nextjs/next.config.ts .
COPY --from=builder /app/apps/nextjs/package.json .
COPY --from=builder /app/pnpm-workspace.yaml ./pnpm-workspace.yaml

COPY --from=builder /app/packages/db/migrations ./db/migrations

# SQLite -> Postgres one-shot data migration tool. Shipped next to the migrate
# bundles so an operator can run, inside the container (WORKDIR /app):
#   node ./db/copy-sqlite-to-postgres.cjs <sqlite-file-path> [--truncate]
COPY --from=builder /app/packages/db/migrations/copy-sqlite-to-postgres.cjs ./db/copy-sqlite-to-postgres.cjs

# better-sqlite3 13 brings its binary ready-made in prebuilds/, and looks for it next to the folder
# of the script that loads it. The migrate bundles and the copy tool are such scripts.
COPY --from=builder /app/node_modules/better-sqlite3/prebuilds/linuxmusl-*.node /app/prebuilds/
RUN ln -s /app/prebuilds /app/db/migrations/prebuilds

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder /app/apps/nextjs/.next/standalone ./
# The output trace does not see a binary whose name is only known at run time
RUN mkdir -p node_modules/better-sqlite3/prebuilds && \
    cp /app/prebuilds/*.node node_modules/better-sqlite3/prebuilds/
COPY --from=builder /app/apps/nextjs/.next/static ./apps/nextjs/.next/static
COPY --from=builder /app/apps/nextjs/public ./apps/nextjs/public
COPY scripts/run.sh ./run.sh
COPY --chmod=755 scripts/entrypoint.sh ./entrypoint.sh
COPY packages/redis/redis.conf /app/redis.conf
COPY nginx.conf /etc/nginx/templates/nginx.conf


# App version for the OpenAPI doc + in-app display, fed from the build (the
# VERSION file, via the workflow's app_version). Read at runtime by
# resolveAppVersion() so the served docs never advertise a stale version.
ARG APP_VERSION=0.0.0
ENV HOMARR_VERSION=${APP_VERSION}
ENV DB_URL='/appdata/db/db.sqlite'
ENV DB_DIALECT='sqlite'
ENV DB_DRIVER='better-sqlite3'
ENV AUTH_PROVIDERS='credentials'
ENV REDIS_IS_EXTERNAL='false'
ENV NODE_ENV='production'

ENTRYPOINT [ "/app/entrypoint.sh" ]
CMD ["sh", "run.sh"]
