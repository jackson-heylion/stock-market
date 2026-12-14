import go from "../backend/build/worker.mjs";
export default {
  async fetch(
    request: Request,
    env: { ASSETS: { fetch: (request: Request) => Promise<Response> } },
    ctx: ExecutionContext,
  ) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return go.fetch(request, env, ctx);
    const snapshot = url.pathname.match(
      /^\/(?:research\/)?data\/([a-z0-9-]+\.json)$/,
    );
    if (snapshot?.[1] === "version.json" && request.method === "GET") {
      url.pathname = "/data/version.json";
      return env.ASSETS.fetch(new Request(url, request));
    }
    if (snapshot && request.method === "GET") {
      try {
        // 继续读取原仓库已有定时任务发布的公开快照，不把 Site 构建时间当行情时间。
        const response = await fetch(
          "https://jackson-heylion.github.io/stock-market/data/" + snapshot[1],
          { signal: AbortSignal.timeout(4000) },
        );
        if (response.ok)
          return new Response(response.body, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "public, max-age=60",
              "X-Jianwei-Snapshot": "github-pages",
            },
          });
      } catch {
        /* 原有快照读取器会继续按文件内时间识别构建副本的时效。 */
      }
      if (url.pathname.startsWith("/research/")) {
        url.pathname = "/data/" + snapshot[1];
        return env.ASSETS.fetch(new Request(url, request));
      }
    }
    return env.ASSETS.fetch(request);
  },
};
