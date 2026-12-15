<p align="center">
  <img src="content/icons/icon-96.png" width="72" height="72" alt="问读 · Paper Questions" />
</p>

# 问读 · Paper Questions (Zotero Plugin)

[![Zotero 中文社区 · 已收录](https://zotero-chinese.com/badges/listed.svg)](https://zotero-chinese.com/plugins/)

**问读（Paper Questions）** 是一款面向 **Zotero 7 / 8 / 10** 的原生右侧停靠侧边栏 AI 论文解读插件：支持 **OpenAI 兼容 API 直连**（DeepSeek、硅基流动、OpenRouter、OpenAI、本地 Ollama 等）与 **本机 CLI 工具**（DeepSeek Harness `dsh`、Codex CLI、Antigravity CLI）双模式，在你阅读 PDF 时于右侧即时呈现**中文译名、全篇精炼概览、原生学术可视化图解、物理页码溯源、全库检索与底部多轮追问**。

## 核心特性

- **Zotero 原生右侧停靠侧边栏**：挂载于 Zotero 主窗口右侧，可自由拖拽调宽，按 `Cmd + Shift + Q`（Win/Linux 为 `Ctrl + Shift + Q`）或点击顶部标签栏 **「问读」** 按钮一键展开/收起（收起零空白占用），支持一键弹出独立大窗（`↗`）。
- **开箱即用的双引擎接入 + 插件内一键点选切模型**：
  - **顶部模型选择器**：支持在侧边栏顶部或设置面板中直接搜索并点选切换模型（自动读取本机 DSH 的 OpenCodeGo / WorkBuddy 模型清单、内置主流 API 预设，并支持一键拉取 OpenAI 兼容接口 `/models` 实时列表）；
  - **API 直连（推荐大众用户）**：内置 DeepSeek、硅基流动、OpenRouter、OpenAI、本地 Ollama 一键预设，填入 API Key（本地模型可留空）即可使用，无需安装任何命令行工具；
  - **本机 CLI 模式**：复用本机已登录的 DeepSeek Harness（`dsh`，自动实时跟随桌面端当前所选模型，也可直接锁定 OpenCodeGo / WorkBuddy 任意模型）、Codex CLI 或 Antigravity CLI。
- **自动跟随当前阅读 PDF + 导入新文献自动分析**：切换 PDF 标签页时侧边栏自动同步对应论文解读；拖入或通过浏览器 Connector 导入新 PDF 时自动排队后台分析（可在设置中随时开关）。
- **无硬性模板的全篇概览**：自动跳过参考文献与致谢，按论文自身逻辑自由拆分为 4–6 章精炼中文 Markdown 概览，每章附原文逐字摘录与 **`PDF 第 X 页 ↗`** 原页直跳。
- **原生极简学术可视化（零外部依赖）**：纯 SVG / HTML 原生渲染，自动适配窄侧边栏与深浅色主题，根据论文内容生成 1–2 张贴合图解：
  - `flow`：研究脉络 / 实验流程 / 系统交互图
  - `bars`：核心量化指标水平对比柱状图（严格基于原文真实数值）
  - `matrix`：学术三线对比表（同时支持 Markdown 管道表格）
  - `hierarchy`：概念框架 / 痛点与机制拆解树
- **底部常驻多轮追问论文聊天框**：针对当前论文基于本地完整 PDF 正文随时追问，支持按需出图、原文页码跳转、历史持久化、独立并发（不阻塞后台文献队列）以及一键「存入正文」。
- **本地优先与隐私安全**：全部解读结果、聊天记录、页级缓存与本地 API 配置仅保存在你本机 Zotero 数据目录下的 `paper-questions/` 文件夹，支持 CSV / JSON 导出与全库秒级检索。

## 安装方式

1. 前往本仓库 [Releases](https://github.com/Drew131382/zotero-paper-questions/releases) 页面下载最新的 `paper-questions-*.xpi` 安装包；
2. 打开 Zotero → **工具（Tools）→ 插件（Plugins）**；
3. 点击右上角齿轮图标 → **Install Plugin From File…**，选择下载好的 `.xpi` 文件安装即可。

## 快速开始

1. 按 `Cmd + Shift + Q`（Windows / Linux：`Ctrl + Shift + Q`）或点击 Zotero 顶部右侧 **「问读」** 按钮展开侧边栏；
2. 点击顶部 **「设置」**：
   - 选择 **「API 直连」**，点选服务商预设（如 DeepSeek / 硅基流动 / OpenRouter / 本地 Ollama）并填入 API Key，点击「测试连接」；
   - 或选择 **DeepSeek Harness / Codex CLI / Antigravity** 复用本机已登录 CLI；
3. 在 Zotero 打开任意 PDF，点击 **「导入并解读」** 或通过 **「+ 导入」** 批量勾选文库论文即可开始。

## 本地打包

```bash
chmod +x build.sh
./build.sh
```

打包产物会输出至 `dist/paper-questions-<version>.xpi`。

## 开源协议

[MIT License](./LICENSE)
