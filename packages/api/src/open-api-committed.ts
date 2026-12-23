import { openApiDocumentAsync } from "./open-api";

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([first], [second]) => (first < second ? -1 : 1))
      .map(([key, child]) => [key, sortKeys(child)]),
  );
};

/**
 * The text of openapi.json at the root of the repository. Reviewers and clients
 * read API changes from its diff, so nothing in it depends on the build: the
 * version is fixed and the keys are sorted.
 */
export const createCommittedDocumentAsync = async () => {
  const document = await openApiDocumentAsync("");
  document.info.version = "0.0.0";
  // The round trip drops undefined values, which JSON cannot hold.
  return `${JSON.stringify(sortKeys(JSON.parse(JSON.stringify(document))), null, 2)}\n`;
};
