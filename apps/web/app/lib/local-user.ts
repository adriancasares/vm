// A local ID is a case-insensitive handle, never a production account ID.
export const localIdPattern = "[a-zA-Z0-9_\\-]{1,32}";
const validId = new RegExp(`^${localIdPattern}$`);

export function localId(value: unknown) {
  return typeof value === "string" && validId.test(value) ? value.toLowerCase() : null;
}
