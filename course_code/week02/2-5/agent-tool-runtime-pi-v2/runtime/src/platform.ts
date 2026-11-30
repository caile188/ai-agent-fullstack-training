// 装配层（依赖注入容器）：把配置、存储、策略、注册中心、MCP 插件、运行时组装成
// 单一 Platform 对象。三个入口（CLI / 审批 API / pi 扩展）共用同一套装配逻辑，
// 保证治理行为在任何入口下完全一致。
import type { ExecutionContext } from "./domain.js";
import { loadConfig, type PlatformConfig } from "./config.js";
import { McpAdapterPlugin } from "./mcp/adapter.js";
import { PolicyEngine } from "./policy.js";
import { ToolRegistry } from "./registry.js";
import { ToolRuntime } from "./runtime.js";
import { PlatformStore } from "./store.js";
import { createOrderTool } from "./tools/order.js";
import { createTicketTool } from "./tools/ticket.js";

export interface Platform {
  config: PlatformConfig;
  store: PlatformStore;
  registry: ToolRegistry;
  policy: PolicyEngine;
  runtime: ToolRuntime;
  mcp?: McpAdapterPlugin;
  close(): Promise<void>;
}

// 装配顺序即依赖方向：config → store → policy → registry（本地工具 + MCP 远端工具）→ runtime。
// runtime 最后构造，因为它依赖前面三者；工具只申报 metadata，治理能力全部由 runtime/policy 赋予。
export async function buildPlatform(options: { configPath?: string; connectMcp?: boolean } = {}): Promise<Platform> {
  const config = loadConfig(options.configPath);
  const store = new PlatformStore(config.runtime.database);
  const policy = new PolicyEngine(config.policy);
  const registry = new ToolRegistry();
  // 本地内置工具：订单查询（只读 HTTP）、工单创建（写入，需人工确认）
  registry.register(createOrderTool(config));
  registry.register(createTicketTool(store));
  let mcp: McpAdapterPlugin | undefined;
  // connectMcp 缺省为 true；--without-mcp 等隔离测试场景可跳过远端连接
  if (options.connectMcp ?? true) {
    mcp = new McpAdapterPlugin(config.mcpServers);
    // attach 内部发现远端工具并注册进同一个 registry，此后 MCP 工具与本地工具治理路径完全一致
    await mcp.attach(registry);
  }
  const runtime = new ToolRuntime(registry, policy, store);
  return {
    config,
    store,
    registry,
    policy,
    runtime,
    mcp,
    async close() {
      await mcp?.close();
    },
  };
}

// 构造一次调用的执行上下文（traceId 是全链路追踪根），后续策略判定、审计、Trace 都携带它。
export function executionContext(input: {
  userId: string;
  tenantId: string;
  roles: string[];
  agentName?: string;
  mode?: "plan" | "execute";
  traceId: string;
  requestId: string;
}): ExecutionContext {
  return {
    traceId: input.traceId,
    requestId: input.requestId,
    userId: input.userId,
    tenantId: input.tenantId,
    roles: input.roles,
    agentName: input.agentName ?? "support-agent",
    mode: input.mode ?? "execute",
  };
}
