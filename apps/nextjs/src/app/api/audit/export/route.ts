import type { NextRequest } from "next/server";

import { auth } from "@homarr/auth/next";

import { exportAuditLogAsync } from "./_export";

// For the web page. API keys use /api/v1/audit/export.
export const GET = async (request: NextRequest) => await exportAuditLogAsync(request, await auth());
