// 独立部署用的客户端兼容层：把 api.xxx(args) 变成 POST /actions。
// 会话 token 由服务端 HttpOnly Cookie 携带，前端脚本读不到。
import { QueryClient } from "@tanstack/react-query";
import type { z } from "zod";

export const spaceQueryClient = new QueryClient();

type ActionDefinition = {
  request: z.ZodType<any>;
  response: z.ZodType<any>;
};
export type ActionClient<T> = {
  [K in keyof T]: T[K] extends ActionDefinition
    ? (args: z.infer<T[K]["request"]>) => Promise<z.infer<T[K]["response"]>>
    : never;
};
export type ApiRequest<T, K extends keyof T> =
  T[K] extends (...args: infer Args) => unknown ? Args[0] : never;
export type ApiResponse<T, K extends keyof T> =
  T[K] extends (...args: any[]) => Promise<infer Result> ? Result : never;

export function createActionClient<T>(): ActionClient<T> {
  return new Proxy({}, {
    get(_target, prop: string) {
      return async (args: unknown) => {
        const res = await fetch("./actions", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: prop, args: args ?? {} }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || `请求失败（${res.status}）`);
        return data;
      };
    },
  }) as ActionClient<T>;
}
