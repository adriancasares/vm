declare module "virtual:preview-captures" {
  const captures: Record<string, import("./ContentPreview").Capture>;
  export default captures;
}
