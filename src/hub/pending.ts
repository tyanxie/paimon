// 通用 WS request-response 等待器
//
// 用于 Hub 向 Edge 发送请求后等待异步回复的场景。
// 通过 token 匹配请求与响应，支持超时自动 reject。

/**
 * 泛型 pending request 管理器。
 * T 为 resolve 时返回的结果类型。
 */
export class PendingRequests<T> {
  private map = new Map<
    string,
    { resolve: (result: T) => void; reject: (err: Error) => void; timer: Timer }
  >();

  /**
   * 注册一个等待中的请求，返回 Promise。
   * @param token 唯一标识，用于匹配响应
   * @param timeoutMs 超时毫秒数，超时后自动 reject
   * @param timeoutMessage 超时时的错误消息
   */
  register(
    token: string,
    timeoutMs: number,
    timeoutMessage?: string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.map.delete(token);
        reject(
          new Error(
            timeoutMessage ?? `Request timed out (${timeoutMs / 1000}s)`,
          ),
        );
      }, timeoutMs);

      this.map.set(token, { resolve, reject, timer });
    });
  }

  private take(token: string) {
    const pending = this.map.get(token);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.map.delete(token);
    return pending;
  }

  resolve(token: string, result: T): void {
    this.take(token)?.resolve(result);
  }

  reject(token: string, error: string | Error): void {
    this.take(token)?.reject(
      typeof error === "string" ? new Error(error) : error,
    );
  }
}
