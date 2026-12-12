// 独立部署用的客户端兼容层：把 api.xxx(args) 变成 POST /actions。
import { QueryClient } from "@tanstack/react-query";

export const spaceQueryClient = new QueryClient();

export function createActionClient<T>() {
  return new Proxy({}, {
    get(_target, prop: string) {
      return async (args: unknown) => {
        const res = await fetch("./actions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: prop, args: args ?? {} }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || `请求失败（${res.status}）`);
        return data;
      };
    },
  }) as T;
}
export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<T[K]>>;
