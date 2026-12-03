(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PQProcess = api;
})(this, function () {
  "use strict";
  // Gecko's native subprocess API captures stdout/stderr separately, sends UTF-8
  // prompts through stdin, and does not require a shell or another local server.
  async function run(Subprocess, spec, options = {}) {
    const { job = null, timeout = 8 * 60 * 1000, setTimer = setTimeout, clearTimer = clearTimeout,
      maxOutput = 8 * 1024 * 1024 } = options;
    if (job?.cancelled) throw new Error("任务已停止");
    const child = await Subprocess.call({ command: spec.command, arguments: [...spec.arguments],
      workdir: spec.workdir || undefined, stderr: "pipe" });
    if (job) job.process = child;
    let timedOut = false, overflow = false, inputError = null;
    const timer = setTimer(() => { timedOut = true; child.kill(0).catch(() => {}); }, timeout);
    async function read(pipe, diagnostic = false) {
      let text = "", length = 0;
      const decoder = new TextDecoder("utf-8");
      while (true) {
        const bytes = await pipe.read();
        if (!bytes.byteLength) break;
        const chunk = decoder.decode(bytes, { stream: true });
        length += chunk.length;
        if (!diagnostic && length > maxOutput) { overflow = true; await child.kill(0); }
        if (diagnostic) text = (text + chunk).slice(-12000);
        else if (length <= maxOutput) text += chunk;
      }
      text += decoder.decode();
      return text;
    }
    try {
      if (job?.cancelled) await child.kill(0);
      const stdoutPromise = read(child.stdout);
      const stderrPromise = read(child.stderr, true);
      const inputPromise = (async () => {
        try { if (spec.input) await child.stdin.write(spec.input); }
        catch (e) { inputError = e; }
        finally { try { await child.stdin.close(); } catch {} }
      })();
      const [exit, stdout, stderr] = await Promise.all([child.wait(), stdoutPromise, stderrPromise, inputPromise]);
      if (job?.cancelled) throw new Error("任务已停止，已完成的内容已保存");
      if (timedOut) throw new Error("Agent 本批处理超时，已保存已完成内容，可继续分析");
      if (overflow) throw new Error("Agent 输出超出大小限制，未保存本批；请减小分块");
      if (inputError && exit.exitCode === 0) throw new Error("未能完整发送论文任务，未保存本批");
      return { exitCode: exit.exitCode, stdout, stderr };
    } catch (e) {
      try { await child.kill(0); } catch {}
      throw e;
    } finally {
      clearTimer(timer);
      if (job?.process === child) job.process = null;
    }
  }
  return { run };
});
