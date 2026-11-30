// 工具注册中心：维护内部名 / 模型名双索引。模型只能看到投影后的 modelName，
// 内部命名空间（含 mcp.* 层级）不对外暴露；snapshot 在每次 Agent Run 开始时
// 按策略白名单裁剪，未授权工具从源头就不会出现在模型的工具清单里。
import type { ExecutionContext, ManagedTool, RegisteredTool } from "./domain.js";
import { toModelToolName } from "./name-mapping.js";
import type { PolicyEngine } from "./policy.js";

export class ToolRegistry {
  private readonly byInternalName = new Map<string, RegisteredTool>();
  private readonly byModelName = new Map<string, RegisteredTool>();

  register(tool: ManagedTool): RegisteredTool {
    const internalName = tool.metadata.internalName;
    if (this.byInternalName.has(internalName)) {
      throw new Error(`Tool already registered: ${internalName}`);
    }
    const modelName = toModelToolName(internalName);
    if (this.byModelName.has(modelName)) {
      throw new Error(`Model tool-name collision: ${modelName}`);
    }
    const registered = { ...tool, modelName };
    this.byInternalName.set(internalName, registered);
    this.byModelName.set(modelName, registered);
    return registered;
  }

  get(internalName: string): RegisteredTool {
    const tool = this.byInternalName.get(internalName);
    if (!tool) throw new Error(`Tool not found: ${internalName}`);
    return tool;
  }

  getByModelName(modelName: string): RegisteredTool {
    const tool = this.byModelName.get(modelName);
    if (!tool) throw new Error(`Tool not found: ${modelName}`);
    return tool;
  }

  list(): RegisteredTool[] {
    return [...this.byInternalName.values()];
  }

  // 模型可见工具快照：先于 Agent Loop 执行一次，决定本次 Run 暴露给模型的工具集合
  snapshot(context: ExecutionContext, policy: PolicyEngine): RegisteredTool[] {
    return this.list().filter((tool) => policy.isVisible(context, tool.metadata.internalName));
  }
}
