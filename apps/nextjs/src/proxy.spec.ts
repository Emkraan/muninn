import { describe, expect, test, vi } from "vitest";

import { config } from "./proxy";

vi.mock("@homarr/api/server", () => ({ api: {} }));
vi.mock("@homarr/translation/middleware", () => ({ createI18nMiddleware: vi.fn() }));

const [source = ""] = config.matcher;
const goesThroughProxy = (path: string) => new RegExp(`^${source}$`).test(path);

describe("proxy matcher", () => {
  test.each(["/sw.js", "/manifest.webmanifest", "/favicon.ico", "/logo/logo.png", "/_next/static/chunks/a.js"])(
    "serves %s as it is, without a language in front",
    (path) => {
      expect(goesThroughProxy(path)).toBe(false);
    },
  );

  test.each(["/", "/manage/tools/api", "/boards/sw.js", "/sw.json", "/api/v1/api-keys", "/manifest.webmanifest/x"])(
    "handles %s",
    (path) => {
      expect(goesThroughProxy(path)).toBe(true);
    },
  );
});
