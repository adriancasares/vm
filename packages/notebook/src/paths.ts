/** Resolve paths against a repository tree, independent of local OS or URL rules. */
export function resolveFile(entry: string, src: string): string {
  for (const path of [entry, src]) {
    if (!path || path.startsWith("/") || /[\\:\u0000-\u001f]/.test(path) || /(?:^|\/)(?:\.{0,2})$/.test(path)) {
      throw Error(`Expected a repository-relative file path: ${path}`);
    }
  }
  const parts = entry.split("/").slice(0, -1);
  if (parts.some(p => !p || p === "." || p === "..")) throw Error(`Invalid notebook path: ${entry}`);
  for (const part of src.split("/")) {
    if (part === "..") {
      if (!parts.pop()) throw Error(`File escapes repository: ${src}`);
    } else if (part !== "." && part) parts.push(part);
  }
  return parts.join("/");
}

export function discoverNotebooks(paths: Iterable<string>): string[] {
  return [...new Set(paths)].filter(path => /(?:^|\/)[^/]+\.notebook\.md$/.test(path))
    .map(path => resolveFile(path, path.split("/").at(-1)!)).sort();
}
