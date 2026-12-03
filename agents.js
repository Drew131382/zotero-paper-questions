(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PQAgents = api;
})(this, function () {
  "use strict";
  const names = { codex: "Codex CLI", antigravity: "Antigravity CLI", dsh: "DeepSeek Harness" };
  function migrate(settings = {}) {
    return { ...settings, agent: settings.agent || "codex",
      paths: { codex: settings.codexPath || "", antigravity: "", dsh: "", ...settings.paths },
      models: { codex: settings.model || "", antigravity: "", dsh: "", ...settings.models },
      dshProfile: settings.dshProfile || "headless" };
  }
  function name(agent) {
    if (!Object.hasOwn(names, agent)) throw new Error("未知的 Agent 类型");
    return names[agent];
  }
  function dshOverlay(model = "") {
    const rows = ["# Temporary invocation overlay; no saved DSH settings are changed.",
      "- id: credentials", "  disabled: false", "- id: authorization", "  disabled: false", "- id: deepseek-account", "  disabled: false"];
    if (model.trim()) {
      const slash = model.indexOf("/");
      if (slash <= 0 || slash === model.length - 1) throw new Error("DSH 模型请填写 provider/model，例如 deepseek/deepseek-chat，或留空");
      rows.push("- id: agent-default-model", "  config:", `    provider: ${JSON.stringify(model.slice(0, slash))}`, `    model: ${JSON.stringify(model.slice(slash + 1))}`);
    }
    return rows.join("\n") + "\n";
  }
  function invocation({ agent, binary, model = "", prompt, schema, schemaPath, outputPath, patchPath, dir, profile = "headless" }) {
    name(agent);
    const common = { command: binary, workdir: dir };
    if (agent === "codex") {
      const args = ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "--color", "never",
        "-c", "web_search=\"disabled\"", "-c", "mcp_servers={}", "-c", "features.apps=false",
        "--output-schema", schemaPath, "--output-last-message", outputPath, "-C", dir];
      if (model.trim()) args.push("--model", model.trim());
      args.push("-");
      return { ...common, arguments: args, input: prompt, outputFile: outputPath };
    }
    if (agent === "antigravity") {
      const args = ["--input-format", "stream-json", "--output-format", "stream-json", "--json-schema", schemaPath,
        "--mode", "plan", "--print-timeout", "8m"];
      if (model.trim()) args.push("--model", model.trim());
      return { ...common, arguments: args, input: JSON.stringify({ event: "user", message: { content: prompt } }) + "\n" };
    }
    if (!/^[\p{L}\p{N}_.-]+$/u.test(profile)) throw new Error("DSH profile 名称只能包含字母、数字、点、下划线和连字符");
    return { ...common, arguments: ["--profile", profile, "--patch", patchPath, "--json", "--permission-mode", "read-only", "--approval-policy", "never", "-"],
      input: "Do NOT call any tools, do NOT read or list any files. Answer directly in one single turn.\n\n" + prompt + "\n\nReturn only JSON matching this JSON Schema:\n" + JSON.stringify(schema) };
  }
  function parseJSON(text) {
    const clean = String(text || "").trim().replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "");
    if (!clean) throw new Error("Agent 未返回答案");
    try { return JSON.parse(clean); } catch {
      const start = clean.indexOf("{");
      const end = clean.lastIndexOf("}");
      if (start !== -1 && end > start) {
        try { return JSON.parse(clean.slice(start, end + 1)); } catch {}
      }
      throw new Error("Agent 答案不是有效 JSON，未保存本批；可以继续重试");
    }
  }
  function events(text) {
    const parsed = [];
    for (const raw of String(text || "").split(/\r?\n/u)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("{") && line.endsWith("}")) {
        try {
          parsed.push(JSON.parse(line));
        } catch {
          // Ignore malformed diagnostic/banner lines emitted by CLI wrappers.
        }
      }
    }
    if (!parsed.length) throw new Error("Agent 输出流未包含有效 JSON 事件；请检查 CLI 版本或包装脚本");
    return parsed;
  }
  function result(agent, stdout) {
    if (agent === "codex") return parseJSON(stdout);
    if (agent === "antigravity") {
      const rows = events(stdout);
      const last = rows.filter(e => e.event === "result").at(-1)?.result
        || rows.filter(e => e.status).at(-1)
        || null;
      if (!last || last.status !== "SUCCESS") throw new Error("Antigravity 未成功完成：" + (last?.error || last?.status || "缺少终止结果，请检查登录及 CLI 版本"));
      return last.structured_output ?? parseJSON(last.response);
    }
    if (agent === "dsh") {
      const rows = events(stdout), last = rows.filter(e => e.type === "final").at(-1);
      if (!last || last.reason?.kind !== "completed") {
        const error = rows.filter(e => e.type === "error").at(-1);
        throw new Error("DSH 未成功完成：" + (error?.message || last?.reason?.kind || "缺少已完成的终止结果"));
      }
      return parseJSON(last.text);
    }
    name(agent);
  }
  function diagnostic(agent, result) {
    const stderr = String(result.stderr || "");
    if (/insufficient\s+balance|quota|402|余额不足|欠费/iu.test(stderr)) {
      return `${name(agent)} 模型账户余额或额度不足（402 QUOTA）。请充值或更换引擎后继续分析；已完成内容已保留。`;
    }
    if (/rate.?limit|too many requests|429/iu.test(stderr)) {
      return `${name(agent)} 请求过于频繁（429 限流），请稍后重试；已完成内容已保留。`;
    }
    if (/authenticat|unauthori|not logged|sign.?in|credential|登录|凭据|401|403/iu.test(stderr)) {
      return `${name(agent)} 登录或授权不可用。请先在对应应用或 CLI 登录；DSH 还需要该 profile 配置的模型服务可用。`;
    }
    if (/unknown (?:option|flag)|unrecognized|invalid flag/iu.test(stderr)) return `${name(agent)} CLI 版本不兼容，请更新官方 CLI。`;
    if (/model|provider|模型/iu.test(stderr)) return `${name(agent)} 模型路由不可用，请检查模型名称、DSH profile 和已配置的模型服务。`;
    return `${name(agent)} 退出码 ${result.exitCode}。请检查 CLI、登录、网络和模型额度；已完成内容已保留。`;
  }
  return { names, name, migrate, dshOverlay, invocation, result, diagnostic };
});
