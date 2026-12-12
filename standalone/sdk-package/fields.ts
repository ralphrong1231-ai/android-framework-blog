// 独立部署用的表单字段兼容层：主站由 SDK 宏按 schema 生成 maxLength 等属性，
// 独立版返回空属性（服务端仍按同一 schema 校验，行为一致）。
const empty: Record<string, unknown> = {};
const proxy: any = new Proxy(empty, { get: () => proxy });
export function actionFields<_T>(): any {
  return proxy;
}
