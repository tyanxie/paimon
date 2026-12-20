/** 统一工作区标识使用的路径，保留根目录的斜杠 */
export function normalizeCwd(rawPath: string): string {
  return rawPath.trim().replace(/\/+$/, "") || "/";
}
