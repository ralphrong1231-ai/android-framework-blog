// 构建前端单文件 dist/index.html（JS/CSS/内容数据内嵌），由 standalone/server.ts serve。
import { mkdirSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const tailwind = (await import("bun-plugin-tailwind")).default;

const shim = {
  name: "sdk-shim",
  setup(build) {
    build.onResolve({ filter: /^@hatch\/space-sdk\/client$/ },
      () => ({ path: join(root, "standalone/sdk-package/client.ts") }));
    build.onResolve({ filter: /^@hatch\/space-sdk\/fields$/ },
      () => ({ path: join(root, "standalone/sdk-package/fields.ts") }));
    build.onResolve({ filter: /^@hatch\/space-sdk$/ },
      () => ({ path: join(root, "standalone/sdk-package/index.ts") }));
    build.onResolve({ filter: /^@space\/privileged$/ },
      () => ({ path: join(root, "server/src/privileged.ts") }));
    // fields 宏在独立版不需要：去掉 macro 属性，运行时走空属性代理
    build.onLoad({ filter: /\.(ts|tsx)$/ }, async (args) => {
      if (!args.path.includes(join("client", "src"))) return undefined;
      const text = await Bun.file(args.path).text();
      if (!text.includes('with { type: "macro" }')) return undefined;
      return {
        contents: text.replaceAll(' with { type: "macro" }', ""),
        loader: args.path.endsWith(".tsx") ? "tsx" : "ts",
      };
    });
  },
};

const result = await Bun.build({
  entrypoints: [join(root, "client/src/main.tsx")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [shim, tailwind],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
let js = "", css = "";
for (const output of result.outputs) {
  const text = await output.text();
  if (output.path.endsWith(".css")) css += text; else js += text;
}
mkdirSync(join(root, "dist"), { recursive: true });
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="color-scheme" content="dark light" />
<meta name="author" content="芮傲 (RalpRong / RA)" />
<meta name="description" content="RA · RalpRong（芮傲）的个人博客：AOSP / Android Framework 项目实战与故障复盘文章，Framework 面试学习为专栏（254 个知识点、77 道真题、精简/全面/详解三档）。" />
<title>RA · RalpRong（芮傲）的博客</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%23010102'/%3E%3Ctext x='50' y='68' font-size='52' text-anchor='middle' fill='%235e6ad2' font-family='sans-serif' font-weight='600'%3ES%3C/text%3E%3C/svg%3E" />
<style>${css}</style>
</head>
<body>
<div class="hatch-space-root" data-generated-space-root=""></div>
<noscript>这个博客需要启用 JavaScript 才能打开。</noscript>
<script>${js.replaceAll("</script", "<\\/script")}</script>
</body>
</html>
`;
const out = join(root, "dist/index.html");
writeFileSync(out, html);
console.log(`dist/index.html  ${statSync(out).size} bytes`);
