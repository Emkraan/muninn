import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { openApiDocumentAsync } from "@homarr/api/open-api";

import { getForwardedPrefix } from "./_forwarded-prefix";

/**
 * GET /api/openapi and /api/openapi.json
 *
 * Served without sign-in, like the document of every other tool: clients read
 * it before they have a key. It describes the API and holds no data of this
 * deployment; every operation in it still asks for its own permission.
 */
export async function GET(request: NextRequest) {
  return NextResponse.json(await openApiDocumentAsync(getForwardedPrefix(request.headers)));
}
