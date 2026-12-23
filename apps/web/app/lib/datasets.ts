export const MiB = 1024 * 1024;
export const notebookLimit = 25 * MiB;
export const fileLimit = 10 * MiB;
export const storageLimit = 100 * MiB;

export interface DatasetFile {
  id: string;
  name: string;
  bytes: number;
  rows: number;
  columns: number;
  status: "private" | "public";
  createdAt: number;
}
