import { z } from "zod/v4";

export const optionsGetWidgetOptionSettingsOutput = z.object({
  server: z.object({ board: z.object({ enableStatusByDefault: z.boolean(), forceDisableStatus: z.boolean() }) }),
});
