import { basename, dirname, extname } from "node:path";
import {
  ExtensionRunner,
  type ExtensionAPI,
  type Extension,
} from "@earendil-works/pi-coding-agent";
import type { RuntimeInfo } from "../../protocol/types";

// reload 会重新加载模块，截获函数与新 Extension 通过同一标识共享当前 runner
const runnerKey = Symbol.for("paimon:runtimeRunner");

/** 复用现有 bindCommandContext 截获位置保存当前 runner */
export function captureRuntimeRunner(runner: ExtensionRunner): void {
  Reflect.set(globalThis, runnerKey, runner);
}

function extensionName(path: string): string {
  const file = basename(path);
  return file === "index.ts" || file === "index.js"
    ? basename(dirname(path))
    : basename(path, extname(path));
}

type ExtensionDisplayInfo = Pick<Extension, "path" | "hidden">;

function isExtensionDisplayInfo(value: unknown): value is ExtensionDisplayInfo {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    typeof value.path === "string" &&
    (!("hidden" in value) ||
      value.hidden === undefined ||
      typeof value.hidden === "boolean")
  );
}

function collectVisibleExtensions(
  runner: ExtensionRunner,
): string[] | undefined {
  try {
    // Pi 的启动列表按 hidden 过滤；内部结构不兼容时省略该分类
    const extensions: unknown = Reflect.get(runner, "extensions");
    if (!Array.isArray(extensions) || !extensions.every(isExtensionDisplayInfo))
      return undefined;
    return extensions
      .filter((extension) => !extension.hidden)
      .map(({ path }) => extensionName(path));
  } catch {
    return undefined;
  }
}

export function collectRuntimeInfo(
  pi: ExtensionAPI,
  sessionId: string,
): RuntimeInfo {
  const info: RuntimeInfo = {};
  try {
    info.tools = pi.getActiveTools();
  } catch {
    // 旧版或失效的 Extension API 不上报该分类
  }

  try {
    const runner: unknown = Reflect.get(globalThis, runnerKey);
    if (!(runner instanceof ExtensionRunner)) return info;
    const ctx = runner.createCommandContext();
    if (ctx.sessionManager.getSessionId() !== sessionId) return info;
    info.extensions = collectVisibleExtensions(runner);
    const options = ctx.getSystemPromptOptions();
    info.contextFiles = options.contextFiles?.map((file) => file.path);
    info.skills = options.skills?.map((skill) => skill.name);
  } catch {
    // 不保留旧 runtime 的资源，已取得的公共 API 数据仍然可用
  }
  return info;
}
