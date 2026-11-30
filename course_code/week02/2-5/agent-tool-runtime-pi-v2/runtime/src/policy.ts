// 策略引擎（纯判定，无副作用）：ToolRuntime 在预检和审批后执行两个时机调用 evaluate。
// 五道检查顺序短路，任一不过立即返回 deny/confirm；全部通过才 allow。
import type {
  ExecutionContext,
  PolicyConfig,
  PolicyDecision,
  RegisteredTool,
} from "./domain.js";

export class PolicyEngine {
  constructor(private readonly config: PolicyConfig) {}

  permissionsFor(context: ExecutionContext): Set<string> {
    return new Set(context.roles.flatMap((role) => this.config.rolePermissions[role] ?? []));
  }

  isVisible(context: ExecutionContext, internalName: string): boolean {
    return (this.config.agentToolAllowlist[context.agentName] ?? []).some((pattern) =>
      pattern.endsWith("*") ? internalName.startsWith(pattern.slice(0, -1)) : internalName === pattern,
    );
  }

  // 检查 1→5 顺序执行；options.approvalSatisfied 仅在审批单执行时为 true，用于放行第 5 关
  evaluate(
    context: ExecutionContext,
    tool: RegisteredTool,
    args: Record<string, unknown>,
    options: { approvalSatisfied?: boolean } = {},
  ): PolicyDecision {
    // 1. Agent 白名单：工具是否对当前 Agent 可见（支持通配符，见 isVisible）
    if (!this.isVisible(context, tool.metadata.internalName)) {
      return { action: "deny", code: "TOOL_NOT_VISIBLE", reason: "工具不在当前 Agent 白名单中" };
    }

    // 2. RBAC：把用户角色展开为权限集合，工具声明的权限必须全部具备
    const permissions = this.permissionsFor(context);
    const missing = tool.metadata.permissions.filter((permission) => !permissions.has(permission));
    if (missing.length > 0) {
      return { action: "deny", code: "RBAC_DENIED", reason: `缺少权限: ${missing.join(", ")}` };
    }

    // 3. 模式约束：plan（只规划不落地）模式下禁止一切写操作
    if (context.mode === "plan" && tool.metadata.risk !== "read") {
      return { action: "deny", code: "PLAN_MODE_DENIED", reason: "plan 模式禁止写操作" };
    }

    // 4. 租户资源域：订单号前缀必须属于当前租户，防止横向越权访问他租户数据
    const orderId = args.order_id;
    if (typeof orderId === "string") {
      const allowedPrefixes = this.config.resourceTenantPrefixes[context.tenantId] ?? [];
      if (!allowedPrefixes.some((prefix) => orderId.startsWith(prefix))) {
        return { action: "deny", code: "RESOURCE_SCOPE_DENIED", reason: "目标订单不属于当前租户" };
      }
    }

    // 5. 人工确认：写类工具默认 requiresConfirmation，未携带审批满足标记时转人工
    if (tool.metadata.requiresConfirmation && !options.approvalSatisfied) {
      return { action: "confirm", code: "APPROVAL_REQUIRED", reason: "该动作必须绑定参数后由人确认" };
    }

    return { action: "allow", code: "OK", reason: "策略检查通过" };
  }
}
