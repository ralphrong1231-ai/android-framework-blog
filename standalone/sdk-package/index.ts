// 独立部署用的 @hatch/space-sdk 兼容层：主站（Muse）用官方 SDK，
// 自有服务器用本文件，actions.ts 代码两边完全一致、不用改。
import { z } from "zod";
export { z };

export interface Ctx {
  db<T = unknown>(): any;
  inference: {
    complete<T>(prompt: string, opts: { schema: z.ZodType<T>; timeout_secs?: number }): Promise<T>;
  };
  invalidateQueries(): void;
}

export function defineAction(config: {
  description: string;
  request: z.ZodType<any>;
  response: z.ZodType<any>;
  handler: (ctx: Ctx, args: any) => Promise<any>;
}) {
  return config;
}
export type ActionsModule = Record<string, ReturnType<typeof defineAction>>;
