import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// 图表、策略和雷达沿用原模块的控件样式。限定作用域，避免覆盖工作台外层样式。
const researchStyles = new Set(
  ["style.css", "theme.css", "radar.css"].map((name) =>
    fileURLToPath(new URL(name, import.meta.url)),
  ),
);
export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  css: {
    postcss: {
      plugins: [{
        postcssPlugin: "scope-research-styles",
        Once(root, { result }) {
          if (!researchStyles.has(result.opts.from ?? "")) return;
          root.walkRules((rule) => {
            if (rule.parent?.type === "atrule" && rule.parent.name.endsWith("keyframes")) return;
            rule.selectors = rule.selectors.map((selector) => {
              const prefix = selector.match(/^(?:(?:html|:root)(?:\[data-theme=(?:"[a-z]+"|'[a-z]+'|[a-z]+)\])?|\[data-theme=(?:"[a-z]+"|'[a-z]+'|[a-z]+)\])(?=$|[\s>:])/)?.[0];
              if (prefix) {
                const rest = selector.slice(prefix.length).replace(/^ body\b/, "");
                return `${prefix} .research-workspace${rest}`;
              }
              if (/^body(?:\b|$)/.test(selector)) return selector.replace(/^body/, ".research-workspace");
              if (selector.startsWith(".compact-hints")) return `.research-workspace${selector}`;
              return `.research-workspace ${selector}`;
            });
          });
        },
      }],
    },
  },
  build: { outDir: "../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788",
      "/data": "http://127.0.0.1:8788",
    },
  },
});
