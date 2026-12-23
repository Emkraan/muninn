// @vitest-environment node
import { randomBytes } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

import AdmZip from "adm-zip";
import Database from "better-sqlite3";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { robustMigrateSqlite } from "@homarr/db/robust-migrate";

import { GET as exportForPageAsync } from "../export/route";
import { GET as exportAsync } from "../../v1/backup/export/route";
import { POST as importAsync } from "../../v1/backup/import/route";

const state = vi.hoisted(() => ({ databasePath: "", encryptionKey: "", session: null as unknown }));

vi.mock("@homarr/core/infrastructure/db/env", () => ({
  dbEnv: {
    DRIVER: "better-sqlite3",
    get URL() {
      return state.databasePath;
    },
  },
}));
vi.mock("@homarr/common/env", () => ({
  env: {
    get SECRET_ENCRYPTION_KEY() {
      return state.encryptionKey;
    },
  },
}));
vi.mock("@homarr/db", () => ({ db: { query: { onboarding: { findFirst: () => ({ step: "finish" }) } } } }));
vi.mock("@homarr/auth/api-key", () => ({
  API_KEY_HEADER_NAME: "ApiKey",
  getSessionFromApiKeyAsync: () => state.session,
}));
vi.mock("@homarr/auth/next", () => ({ auth: () => state.session }));

const createSession = (isApiKey?: true) => ({ isApiKey, user: { permissions: ["other-manage-backup"] } });
const createKey = () => randomBytes(32).toString("hex");

const exportZipAsync = async () => {
  const response = await exportAsync(new NextRequest("http://localhost/api/v1/backup/export"));
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
};

const importZipAsync = async (zip: Buffer) => {
  const body = new FormData();
  body.set("file", new File([new Uint8Array(zip)], "backup.zip"));
  return await importAsync(new NextRequest("http://localhost/api/v1/backup/import", { method: "POST", body }));
};

const withDatabase = <TResult>(callback: (database: InstanceType<typeof Database>) => TResult) => {
  const database = new Database(state.databasePath);
  try {
    return callback(database);
  } finally {
    database.close();
  }
};
const countIntegrations = () =>
  withDatabase((database) => database.prepare('SELECT COUNT(*) AS "count" FROM "integration"').get());

describe("backup with an API key", () => {
  beforeEach(() => {
    // A restore ends the process a moment later.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    state.databasePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "muninn-key-backup-")), "db.sqlite");
    state.encryptionKey = createKey();
    state.session = createSession(true);
    withDatabase((database) => {
      robustMigrateSqlite(database, { migrationsFolder: "./packages/db/migrations/sqlite" });
      database.exec(`
        INSERT INTO "integration" ("id", "name", "url", "kind") VALUES ('one', 'One', 'http://one', 'plex');
        INSERT INTO "integrationSecret" ("integration_id", "kind", "value", "updated_at")
        VALUES ('one', 'apiKey', 'aa.bb', 0);
      `);
    });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    fs.rmSync(path.dirname(state.databasePath), { recursive: true, force: true });
  });

  test("the file does not contain the encryption key and restores on the same deployment", async () => {
    const zip = await exportZipAsync();
    const metadata = new AdmZip(zip).readAsText("metadata.json");
    expect(metadata).not.toContain(state.encryptionKey);
    expect(JSON.parse(metadata)).toHaveProperty("encryptionKeyFingerprint");

    withDatabase((database) => database.exec('DELETE FROM "integration"'));
    expect(countIntegrations()).toEqual({ count: 0 });

    expect((await importZipAsync(zip)).status).toBe(200);
    expect(countIntegrations()).toEqual({ count: 1 });
  });

  test("a deployment with another encryption key refuses the file and keeps its data", async () => {
    const zip = await exportZipAsync();
    withDatabase((database) => database.exec('DELETE FROM "integration"'));
    state.encryptionKey = createKey();

    const response = await importZipAsync(zip);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("no encryption key") as string });
    expect(countIntegrations()).toEqual({ count: 0 });
  });

  test("a person still gets the encryption key with the file", async () => {
    state.session = createSession();
    const response = await exportForPageAsync(new NextRequest("http://localhost/api/backup/export"));
    const zip = new AdmZip(Buffer.from(await response.arrayBuffer()));
    expect(zip.readAsText("metadata.json")).toContain(state.encryptionKey);
  });

  test("without the permission both are refused", async () => {
    state.session = { isApiKey: true, user: { permissions: [] } };
    expect((await exportAsync(new NextRequest("http://localhost/api/backup/export"))).status).toBe(403);
    expect((await importZipAsync(Buffer.from("")))?.status).toBe(403);
  });
});
