import type { NextRequest } from "next/server";

import { auth } from "@homarr/auth/next";

import { restoreBackupAsync } from "./_import";

// For the web page. API keys use /api/v1/backup/import.
export const POST = async (request: NextRequest) => await restoreBackupAsync(request, await auth());
