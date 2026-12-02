import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  mkdirSync,
  copyFileSync,
  cpSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(new URL("..", import.meta.url).pathname);
const localGo = `${homedir()}/sdk/go1.26.11/bin/go`;
const go = process.env.GO_BINARY || (existsSync(localGo) ? localGo : "go");
execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
  cwd: root,
  stdio: "inherit",
});
const research = resolve(root, "dist/client/research");
mkdirSync(research, { recursive: true });
for (const file of readdirSync(root))
  if (/\.(?:js|css)$/.test(file))
    copyFileSync(resolve(root, file), resolve(research, file));
let legacy = readFileSync(resolve(root, "index.html"), "utf8").replace(
  'src="./app.js"',
  'src="./cloud-bootstrap.js"',
);
legacy = legacy.replace(
  "</head>",
  `<style>html[data-embedded] .sidebar,html[data-embedded] .topbar,html[data-embedded] .footer{display:none}html[data-embedded] .workspace{margin-left:0;min-width:0}html[data-embedded] .shell{display:block}html[data-embedded] .main{padding:20px 12px}html[data-embedded] .eyebrow{display:none}</style></head>`,
);
legacy = legacy
  .replaceAll("本地浏览器保存", "数据库保存")
  .replaceAll("本地数据保存", "数据库保存")
  .replaceAll("独立本地模拟账户", "独立模拟账户");
writeFileSync(resolve(research, "index.html"), legacy);
cpSync(resolve(root, "data"), resolve(research, "data"), { recursive: true });
cpSync(resolve(root, "data"), resolve(root, "dist/client/data"), {
  recursive: true,
});
execFileSync(
  go,
  ["run", "github.com/syumai/workers-go/cmd/workers-assets-gen", "-mode=go"],
  { cwd: resolve(root, "backend"), stdio: "inherit" },
);
execFileSync(
  go,
  [
    "build",
    "-trimpath",
    "-ldflags=-s -w",
    "-o",
    "build/app.wasm",
    "./cmd/worker",
  ],
  {
    cwd: resolve(root, "backend"),
    env: { ...process.env, GOOS: "js", GOARCH: "wasm" },
    stdio: "inherit",
  },
);
mkdirSync(resolve(root, "dist/server"), { recursive: true });
await build({
  entryPoints: [resolve(root, "worker/index.ts")],
  outfile: resolve(root, "dist/server/index.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["cloudflare:*", "*.wasm"],
  minify: true,
});
copyFileSync(
  resolve(root, "backend/build/app.wasm"),
  resolve(root, "dist/server/app.wasm"),
);
mkdirSync(resolve(root, "dist/.openai"), { recursive: true });
copyFileSync(
  resolve(root, ".openai/hosting.json"),
  resolve(root, "dist/.openai/hosting.json"),
);
// Workers 的资源绑定与 Wasm 模块配置随构建产物保存，供本地和托管部署复用。
writeFileSync(
  resolve(root, "dist/server/wrangler.json"),
  JSON.stringify(
    {
      name: "jianwei-market-lab",
      main: "index.js",
      compatibility_date: "2026-11-01",
      assets: {
        directory: "../client",
        binding: "ASSETS",
        run_worker_first: true,
      },
      rules: [
        { type: "CompiledWasm", globs: ["**/*.wasm"], fallthrough: true },
      ],
    },
    null,
    2,
  ),
);
console.log(
  "Built React UI, Go WebAssembly, database manifest, and preserved research workspace.",
);
