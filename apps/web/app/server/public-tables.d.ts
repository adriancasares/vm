declare module "virtual:public-tables" {
  const tables: Record<string, { hash: string; bytes: string }>;
  export default tables;
}
