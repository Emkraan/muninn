import type { NextRequest } from "next/server";

import { auth } from "@homarr/auth/next";

import { exportBackupAsync } from "./_export";

// For the web page. API keys use /api/v1/backup/export.
export const GET = async (request: NextRequest) => await exportBackupAsync(request, await auth());
