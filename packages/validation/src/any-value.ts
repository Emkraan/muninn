import { z } from "zod/v4";

/**
 * A value whose shape Muninn does not decide. The OpenAPI document repeats the
 * reason, so that a reader knows it was not forgotten.
 */
export const anyValue = (reason: string) => z.unknown().meta({ "x-any": reason });

/** The settings of a widget. Which ones exist depends on its kind. */
export const widgetOptionsRecordSchema = z.record(
  z.string(),
  anyValue("Each kind of widget has its own options; get_board returns the ones in use."),
);
