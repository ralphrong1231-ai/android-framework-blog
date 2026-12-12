// 独立部署用的 @hatch/space-sdk 兼容层：主站（Muse）用官方 SDK，
// 自有服务器用本文件，actions.ts / privileged.ts 代码两边一致。
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
export { z };

export interface Ctx {
  db<T extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<T>;
  inference: {
    complete<T>(
      prompt: string,
      opts: { schema: z.ZodType<T>; timeout_secs?: number },
    ): Promise<T>;
  };
  invalidateQueries(): void;
  spaceDir: string;
  viewer?: { source?: string; delegate?: boolean };
  clientIp?: string;
  defaultRegistrationMode?: "email" | "open" | "closed";
  defaultPowDifficulty?: number;
  executePrivileged(contract: { name: string }, args: any): Promise<any>;
}

export function defineAction<
  Req extends z.ZodType<any>,
  Res extends z.ZodType<any>,
>(config: {
  description: string;
  privileged?: readonly { name: string }[];
  request: Req;
  response: Res;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}) {
  return config;
}
export type ActionsModule = Record<string, ReturnType<typeof defineAction>>;

export function definePrivilegedContracts<
  T extends Record<string, { request: z.ZodType<any>; response: z.ZodType<any> }>,
>(contracts: T) {
  return Object.fromEntries(
    Object.entries(contracts).map(([name, contract]) => [
      name,
      { ...contract, name },
    ]),
  ) as { [K in keyof T]: T[K] & { name: K } };
}

export function definePrivilegedHandlers(
  _contracts: Record<string, unknown>,
  handlers: Record<string, (args: any) => Promise<any>>,
) {
  return handlers;
}
