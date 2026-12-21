export function paging(value: string | null, size: number) {
  const n = Number(value);
  const page = n > 0 && Number.isInteger(n) && Number.isSafeInteger(n * size) ? n : 1;
  return { page, size, options: { limit: size + 1, offset: (page - 1) * size } };
}

export function listingPath(path: string, page: number) {
  return path + ".md" + (page > 1 ? "?page=" + page : "");
}
