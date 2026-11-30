// 内部名 → 模型可见名的单向投影：点号转双下划线、非法字符转下划线，
// 既满足模型工具名字符约束，也避免内部命名空间（含 mcp.* 层级）泄露给模型。
const MODEL_TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export function toModelToolName(internalName: string): string {
  const mapped = internalName.replaceAll(".", "__").replace(/[^A-Za-z0-9_-]/g, "_");
  if (!MODEL_TOOL_NAME.test(mapped)) {
    throw new Error(`Tool name cannot be projected safely: ${internalName}`);
  }
  return mapped;
}
