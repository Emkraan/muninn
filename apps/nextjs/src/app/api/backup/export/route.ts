import fs from "fs";
import path from "path";

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import AdmZip from "adm-zip";
import Database from "better-sqlite3";

import { env } from "@homarr/common/env";
import { dbEnv } from "@homarr/core/infrastructure/db/env";

import { getSessionFromRequestAsync } from "../../_session";
import { createEncryptionKeyFingerprint } from "../shared";

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequestAsync(request);
  if (!session?.user.permissions.includes("other-manage-backup")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  if (dbEnv.DRIVER !== "better-sqlite3") {
    return NextResponse.json({ error: "SQLite backup is only available for SQLite databases" }, { status: 400 });
  }

  const dbPath = dbEnv.URL as string | undefined;
  if (!dbPath || !fs.existsSync(dbPath)) {
    return NextResponse.json({ error: "Database file not found" }, { status: 500 });
  }

  const tempPath = path.join(path.dirname(dbPath), "db.backup.sqlite");
  let sourceDb: InstanceType<typeof Database> | null = null;

  try {
    sourceDb = new Database(dbPath, { readonly: true });
    sourceDb.pragma("wal_checkpoint(TRUNCATE)");
    sourceDb.exec(`VACUUM INTO '${tempPath}'`);
    sourceDb.close();
    sourceDb = null;

    const dbBuffer = fs.readFileSync(tempPath);

    const metadata = {
      homarrVersion: process.env.HOMARR_VERSION ?? "unknown",
      exportedAt: new Date().toISOString(),
      dbDialect: "sqlite",
      encryptionKeyFingerprint: createEncryptionKeyFingerprint(env.SECRET_ENCRYPTION_KEY),
      // An answer to an API key passes through scripts and their logs, so the key that opens every
      // stored secret stays out of it. The fingerprint is enough to restore on the same deployment.
      ...(session.isApiKey ? {} : { encryptionKey: env.SECRET_ENCRYPTION_KEY }),
    };

    const zip = new AdmZip();
    zip.addFile("db.sqlite", dbBuffer);
    zip.addFile("metadata.json", Buffer.from(JSON.stringify(metadata, null, 2)));

    // adm-zip 0.6.0 ships bundled types whose toBuffer() returns the generic
    // Buffer<ArrayBufferLike>, which is not assignable to BodyInit. The runtime
    // buffer is always ArrayBuffer-backed, so narrow it back to Buffer<ArrayBuffer>.
    const zipBuffer = zip.toBuffer() as Buffer<ArrayBuffer>;

    const date = new Date().toISOString().split("T")[0];
    const filename = `muninn-backup-${date}.zip`;

    return new NextResponse(zipBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": zipBuffer.length.toString(),
      },
    });
  } catch (error) {
    console.error("[backup/export] Export failed:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: `Export failed: ${message}` }, { status: 500 });
  } finally {
    sourceDb?.close();
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch (cleanupErr) {
      console.error("[backup/export] Failed to clean up temp file:", cleanupErr);
    }
  }
}
