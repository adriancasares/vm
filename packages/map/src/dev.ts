// Bundlers replace `process.env.NODE_ENV`; without one, `process` is missing and we assume development.
declare const process: { env: { NODE_ENV?: string } };
export const DEV = (() => {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return true;
  }
})();

const warned = new Set<string>();
/** console.warn once per message, in development only. */
export function warn(message: string) {
  if (!DEV || warned.has(message)) return;
  warned.add(message);
  console.warn(`@models/map: ${message}`);
}
