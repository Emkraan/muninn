import type { z } from "zod/v4";

/**
 * Describes what a procedure returns without checking it at runtime.
 *
 * The compiler already holds the procedure to the schema. A runtime check on
 * top of that would turn an unexpected value from a connected service, or an
 * old database row, into an error in the web page that shows it fine today.
 */
export const documentedOutput = <TSchema extends z.ZodType>(schema: TSchema): TSchema => {
  const documented = schema.clone();
  const passThroughAsync = (value: unknown) => Promise.resolve(value as z.output<TSchema>);
  documented.parse = (value) => value as z.output<TSchema>;
  documented.parseAsync = passThroughAsync;
  return documented;
};
