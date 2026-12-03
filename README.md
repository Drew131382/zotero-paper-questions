# 问读 · Paper Questions (Zotero Plugin)

**问读（Paper Questions）** 是一款面向 **Zotero 7 / 8 / 10** 的原生右侧停靠侧边栏插件：无需填写独立 API Key，直接调用你本机已登录的 AI CLI（支持 **DeepSeek Harness (`dsh`)**、**Codex CLI**、**Antigravity CLI**），在你阅读 PDF 时于右侧即时呈现**中文译名、全篇精炼概览、原生学术可视化图解、物理页码溯源、全库检索与底部多轮追问**。

## 核心特性

- **Zotero 原生右侧停靠侧边栏**：挂载于 Zotero 主窗口右侧，可自由拖拽调宽，按 `Cmd + Shift + Q`（Win/Linux 为 `Ctrl + Shift + Q`）或点击顶部标签栏 **「问读」** 按钮一键展开/收起（收起零空白占用），支持一键弹出独立大窗（`↗`）。
- **自动跟随当前阅读 PDF + 导入新文献自动分析**：切换 PDF 标签页时侧边栏自动同步对应论文解读；拖入或通过浏览器 Connector 导入新 PDF 时自动排队后台分析（可在设置中开关）。
- **无硬性模板的全篇概览**：自动跳过参考文献与致谢，按论文自身逻辑自由拆分为 4–6 章精炼中文 Markdown 概览，每章附原文逐字摘录与 **`PDF 第 X 页 ↗`** 原页直跳。
- **原生极简学术可视化（零外部依赖）**：纯 SVG / HTML 原生渲染，自动适配窄侧边栏与深浅色主题，根据论文内容生成 1–2 张贴合图解：
  - `flow`：研究脉络 / 实验流程 / 系统交互图
  - `bars`：核心量化指标水平对比柱状图（严格基于原文真实数值）
  - `matrix`：学术三线对比表（同时支持 Markdown 管道表格）
  - `hierarchy`：概念框架 / 痛点与机制拆解树
- **底部常驻多轮追问论文聊天框**：针对当前论文基于本地完整 PDF 正文随时追问，支持按需出图、原文页码跳转、历史持久化、独立并发（不阻塞后台文献队列）以及一键「存入正文」。
- **实时跟随 DSH 桌面端模型**：使用 DeepSeek Harness (`dsh`) 时，模型留空即自动实时读取 `~/.dsh/profiles/desktop/cordis.patch.yml` 的当前所选模型，在 DSH 里切什么模型，插件就跟着无缝用什么模型。
- **本地优先与隐私安全**：全部解读结果、聊天记录与页级缓存仅保存在你本机 Zotero 数据目录下的 `paper-questions/` 文件夹，支持 CSV / JSON 导出与全库秒级检索。

## 安装方式

1. 前往本仓库 [Releases](https://github.com/drew131382-create/zotero-paper-questions/releases) 页面下载最新的 `paper-questions-*.xpi` 安装包；
2. 打开 Zotero → **工具（Tools）→ 插件（Plugins）**；
3. 点击右上角齿轮图标 → **Install Plugin From File…**，选择下载好的 `.xpi` 文件安装即可。

## 前置依赖（任选其一）

本插件复用你本机已登录的官方 CLI 工具，无需在 Zotero 内重复配置 API Key：
- **DeepSeek Harness (`dsh`)**：安装 DeepSeek Harness 桌面端后自动识别内置 `dsh` CLI；
- **Codex CLI (`codex`)**：安装并完成 `codex login`；
- **Antigravity CLI (`agy`)**：安装官方 `agy` CLI 并在设置中选择可执行路径。

## 本地打包

```bash
chmod +x build.sh
./build.sh
```

打包产物会输出至 `dist/paper-questions-<version>.xpi`。

## 开源协议

[MIT License](./LICENSE)
