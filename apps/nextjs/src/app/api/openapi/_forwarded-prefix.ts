/**
 * The path a gateway strips before it passes a request on, or an empty string.
 * Anyone can send this header and it ends up in the document, so only a plain
 * path is accepted.
 */
export const getForwardedPrefix = (headers: Pick<Headers, "get">) => {
  const prefix = headers.get("x-forwarded-prefix")?.replace(/\/+$/, "") ?? "";
  return /^(\/[\w.~-]+)+$/.test(prefix) ? prefix : "";
};
