"use strict";
var PQUI = {
  controller: null,
  core: null,
  isSidebar: false,
  ready: false,
  view: "reader",          // "reader" | "search"
  searchSubmode: "papers", // "papers" | "items"
  sidebarCollapsed: false,
  docFilter: "all",        // "all" | "unread" | "pending"
  docID: null,
  paperStatusFilter: "",
  paperTagFilter: "",
  globalStatusFilter: "",
  globalCategoryFilter: "",
  searchRenderLimit: 80,
  dismissedBannerID: null,
  expandedQuotes: new Set(),
  editingRef: null,
  editStatus: "未读",
  draftAgent: "codex",
  settingsDraft: null,
  pickerState: { agent: "dsh", items: [], forSettings: false, loading: false },
  lastExportEntries: [],
  importState: {
    libraries: [],
    activeLibraryID: null,
    activeCollectionID: null,
    activeUnfiled: false,
    items: [],
    filtered: [],
    selectedIDs: new Set(),
    onlyPDF: true,
    hideImported: false,
    includeSubcollections: true,
    renderLimit: 200,
    loading: false
  },
  $: id => document.getElementById(id),
  text(tag, value, className = "") {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  },
  // Highlight search terms AND subtle tabular metrics (p<.05, N=60, 98.3%, d=.91, etc.)
  formatInline(text, terms = []) {
    const frag = document.createDocumentFragment();
    const raw = String(text || "");
    if (!raw) return frag;

    const metricRe = /((?:[pPdDFtTrR]\s*[=<>≤≥]\s*-?\d*\.?\d+|[Nn]\s*=\s*\d+(?:[–\-]\d+)?|\d+(?:\.\d+)?%))/g;
    const renderMetrics = str => {
      const f = document.createDocumentFragment();
      let last = 0, m;
      while ((m = metricRe.exec(str)) !== null) {
        if (m.index > last) f.appendChild(document.createTextNode(str.slice(last, m.index)));
        f.appendChild(this.text("span", m[0], "metric"));
        last = m.index + m[0].length;
      }
      if (last < str.length) f.appendChild(document.createTextNode(str.slice(last)));
      return f;
    };

    if (!terms.length) {
      frag.appendChild(renderMetrics(raw));
      return frag;
    }

    const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
    const re = new RegExp(`(${escaped})`, "giu");
    let last = 0, m;
    while ((m = re.exec(raw)) !== null) {
      if (m.index > last) frag.appendChild(renderMetrics(raw.slice(last, m.index)));
      const mark = document.createElement("mark");
      mark.textContent = m[0];
      frag.appendChild(mark);
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    if (last < raw.length) frag.appendChild(renderMetrics(raw.slice(last)));
    return frag;
  },
  // Inline Markdown (**bold**, `code`) layered safely over metric & search highlighting (zero innerHTML)
  formatMarkdownInline(text, terms = []) {
    const frag = document.createDocumentFragment();
    const raw = String(text || "");
    if (!raw) return frag;
    const tokenRe = /(\*\*([^*\n]+?)\*\*|`([^`\n]+?)`)/gu;
    let last = 0, m;
    while ((m = tokenRe.exec(raw)) !== null) {
      if (m.index > last) frag.appendChild(this.formatInline(raw.slice(last, m.index), terms));
      if (m[2] !== undefined) {
        const strong = document.createElement("strong");
        strong.appendChild(this.formatInline(m[2], terms));
        frag.appendChild(strong);
      } else if (m[3] !== undefined) {
        frag.appendChild(this.text("code", m[3], "md-code"));
      }
      last = m.index + m[0].length;
    }
    if (last < raw.length) frag.appendChild(this.formatInline(raw.slice(last), terms));
    return frag;
  },
  // Clean, XSS-safe DOM Markdown renderer for detailed free-form paper reading
  renderMarkdown(text, terms = []) {
    const wrapper = this.text("div", "", "md-body");
    const raw = String(text || "").replace(/\r\n?/gu, "\n").trim();
    if (!raw) return wrapper;

    const lines = raw.split("\n");
    let paraBuf = [];
    let listEl = null;
    let listType = null;
    let quoteBuf = [];
    let tableBuf = [];

    const parsePipeRow = line => line.replace(/^\||\|$/gu, "").split("|").map(c => c.trim());
    const isTableSep = line => /^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/u.test(line);

    const flushPara = () => {
      if (!paraBuf.length) return;
      const p = this.text("p", "", "md-p");
      p.appendChild(this.formatMarkdownInline(paraBuf.join(" "), terms));
      wrapper.appendChild(p);
      paraBuf = [];
    };
    const flushList = () => {
      if (!listEl) return;
      wrapper.appendChild(listEl);
      listEl = null;
      listType = null;
    };
    const flushQuote = () => {
      if (!quoteBuf.length) return;
      const bq = this.text("blockquote", "", "md-quote");
      bq.appendChild(this.formatMarkdownInline(quoteBuf.join(" "), terms));
      wrapper.appendChild(bq);
      quoteBuf = [];
    };
    const flushTable = () => {
      if (!tableBuf.length) return;
      if (tableBuf.length >= 2 && isTableSep(tableBuf[1])) {
        const headers = parsePipeRow(tableBuf[0]);
        const bodyLines = tableBuf.slice(2);
        const wrap = this.text("div", "", "v-matrix-wrap");
        const table = this.text("table", "", "v-matrix md-table");
        const thead = document.createElement("thead");
        const trH = document.createElement("tr");
        for (const h of headers) {
          const th = document.createElement("th");
          th.appendChild(this.formatMarkdownInline(h, terms));
          trH.appendChild(th);
        }
        thead.appendChild(trH);
        table.appendChild(thead);
        const tbody = document.createElement("tbody");
        for (const rowLine of bodyLines) {
          const cells = parsePipeRow(rowLine);
          const tr = document.createElement("tr");
          headers.forEach((_, idx) => {
            const td = this.text("td", "", idx === 0 ? "v-matrix-lead" : "");
            td.appendChild(this.formatMarkdownInline(cells[idx] || "", terms));
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        wrapper.appendChild(wrap);
      } else {
        for (const tl of tableBuf) paraBuf.push(tl);
        flushPara();
      }
      tableBuf = [];
    };
    const flushAll = () => { flushPara(); flushList(); flushQuote(); flushTable(); };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) { flushAll(); continue; }

      if (line.includes("|") && (tableBuf.length > 0 || /^\|?.+\|.+\|?$/u.test(line))) {
        flushPara(); flushList(); flushQuote();
        tableBuf.push(line);
        continue;
      }
      if (tableBuf.length) flushTable();

      const hMatch = line.match(/^#{1,6}\s+(.+)$/u);
      if (hMatch) {
        flushAll();
        const h = this.text("h4", "", "md-h");
        h.appendChild(this.formatMarkdownInline(hMatch[1].trim(), terms));
        wrapper.appendChild(h);
        continue;
      }

      const qMatch = line.match(/^>\s*(.+)$/u);
      if (qMatch) {
        flushPara(); flushList();
        quoteBuf.push(qMatch[1].trim());
        continue;
      }

      const ulMatch = line.match(/^[-*•·]\s+(.+)$/u);
      if (ulMatch) {
        flushPara(); flushQuote();
        if (listType !== "ul") { flushList(); listEl = this.text("ul", "", "md-ul"); listType = "ul"; }
        const li = document.createElement("li");
        li.appendChild(this.formatMarkdownInline(ulMatch[1].trim(), terms));
        listEl.appendChild(li);
        continue;
      }

      const olMatch = line.match(/^\d+[.)、]\s+(.+)$/u);
      if (olMatch) {
        flushPara(); flushQuote();
        if (listType !== "ol") { flushList(); listEl = this.text("ol", "", "md-ol"); listType = "ol"; }
        const li = document.createElement("li");
        li.appendChild(this.formatMarkdownInline(olMatch[1].trim(), terms));
        listEl.appendChild(li);
        continue;
      }

      flushList(); flushQuote();
      paraBuf.push(line);
    }
    flushAll();
    return wrapper;
  },
  renderVisualFigures(visuals, docID) {
    if (!Array.isArray(visuals) || !visuals.length || typeof PQVisuals === "undefined") return null;
    const frag = document.createDocumentFragment();
    let count = 0;
    for (const v of visuals) {
      const fig = PQVisuals.renderFigure(v, {
        doc: document,
        onJumpPage: page => this.action(() => this.controller.openEvidence(docID, { page }))
      });
      if (fig) {
        frag.appendChild(fig);
        count++;
      }
    }
    return count ? frag : null;
  },
  renderBodyContent(row, terms = []) {
    const answer = String(row?.answer || "");
    const looksMarkdown = row?.kind === "section" || /\*\*|^#{1,6}\s|^[-*]\s|^\d+\.\s|\n\n/mu.test(answer);
    return looksMarkdown ? this.renderMarkdown(answer, terms) : this.renderStructuredText(answer, terms);
  },
  // Render concise structured key-value rows or scannable bullets from multi-line/prose text
  renderStructuredText(text, terms = []) {
    const wrapper = this.text("div", "", "structured-body");
    const raw = String(text || "").trim();
    if (!raw) return wrapper;

    const kvRe = /^([^\s：:，。；]{2,10})[：:]\s*(.+)$/u;
    const stripBullet = s => s.replace(/^(?:[-•·*]|（\d+）|\(\d+\)|[①-⑩]|\d+[.)、])\s*/u, "").trim();

    const appendKV = (container, line) => {
      const m = line.match(kvRe);
      if (m) {
        container.appendChild(this.text("strong", m[1] + "：", "kv-label"));
        container.appendChild(this.formatInline(m[2], terms));
      } else {
        container.appendChild(this.formatInline(line, terms));
      }
    };

    // 1. Split explicit newlines or numbered items like (1)/1)/①
    let parts = raw.split(/\n+/u).map(s => s.trim()).filter(Boolean);
    if (parts.length === 1) {
      const numbered = raw.split(/(?=(?:（\d+）|\(\d+\)|[①②③④⑤⑥⑦⑧⑨⑩]|\b\d+\)\s))/u).map(s => s.trim()).filter(Boolean);
      if (numbered.length >= 2) parts = numbered;
    }

    // 2. If still one long paragraph (> 85 chars), split on Chinese semicolons when 2+ substantial clauses exist
    if (parts.length === 1 && raw.length > 85) {
      const semi = raw.split(/[；;]\s*/u).map(s => s.trim()).filter(Boolean);
      if (semi.length >= 2 && semi.every(s => s.length >= 8)) {
        parts = semi.map((s, idx) => (idx < semi.length - 1 && !/[。！？.]$/.test(s) ? s + "。" : s));
      }
    }

    if (parts.length >= 2) {
      // Check whether the lines are cleanly structured as Key: Value rows
      const cleanedParts = parts.map(stripBullet).filter(Boolean);
      const kvMatches = cleanedParts.map(line => line.match(kvRe));
      const kvCount = kvMatches.filter(Boolean).length;

      if (kvCount >= 2 && kvCount >= Math.ceil(cleanedParts.length * 0.6)) {
        const dl = this.text("div", "", "kv-grid");
        for (let i = 0; i < cleanedParts.length; i++) {
          const m = kvMatches[i];
          const row = this.text("div", "", "kv-row" + (m ? "" : " kv-row-plain"));
          if (m) {
            row.appendChild(this.text("span", m[1], "kv-key"));
            const val = this.text("span", "", "kv-val");
            val.appendChild(this.formatInline(m[2], terms));
            row.appendChild(val);
          } else {
            const val = this.text("span", "", "kv-val");
            val.appendChild(this.formatInline(cleanedParts[i], terms));
            row.appendChild(val);
          }
          dl.appendChild(row);
        }
        wrapper.appendChild(dl);
        return wrapper;
      }

      // Otherwise render optional lead + concise bulleted list
      const firstIsLead = parts.length >= 3 && (/[：:]$/.test(parts[0]) || (!/^(?:[-•·*]|（\d+）|\(\d+\)|[①-⑩]|\d+\))/.test(parts[0]) && parts[0].length <= 60));
      const listItems = firstIsLead ? parts.slice(1) : parts;
      if (firstIsLead) {
        const p = this.text("p", "", "structured-lead");
        p.appendChild(this.formatInline(parts[0], terms));
        wrapper.appendChild(p);
      }
      const ul = this.text("ul", "", "structured-list");
      for (const item of listItems) {
        const cleaned = stripBullet(item);
        if (!cleaned) continue;
        const li = document.createElement("li");
        appendKV(li, cleaned);
        ul.appendChild(li);
      }
      wrapper.appendChild(ul);
      return wrapper;
    }

    // 3. Single short/medium paragraph: distinguish lead sentence if multi-sentence
    const singleCleaned = stripBullet(raw);
    const singleKV = singleCleaned.match(kvRe);
    if (singleKV) {
      const dl = this.text("div", "", "kv-grid");
      const row = this.text("div", "", "kv-row");
      row.appendChild(this.text("span", singleKV[1], "kv-key"));
      const val = this.text("span", "", "kv-val");
      val.appendChild(this.formatInline(singleKV[2], terms));
      row.appendChild(val);
      dl.appendChild(row);
      wrapper.appendChild(dl);
      return wrapper;
    }

    const sentMatch = raw.match(/^([^。！？]{16,120}[。！？])\s*(.+)$/u);
    if (sentMatch) {
      const pLead = this.text("p", "", "structured-lead");
      appendKV(pLead, sentMatch[1]);
      const pRest = document.createElement("p");
      appendKV(pRest, sentMatch[2]);
      wrapper.append(pLead, pRest);
    } else {
      const p = document.createElement("p");
      appendKV(p, raw);
      wrapper.appendChild(p);
    }
    return wrapper;
  },
  displayTitle(doc) {
    return (doc?.titleZh && doc.titleZh.trim()) ? doc.titleZh.trim() : (doc?.title || "未命名论文");
  },
  hasSeparateOrigTitle(doc) {
    return Boolean(doc?.titleZh && doc.titleZh.trim() && doc.title && doc.titleZh.trim() !== doc.title.trim());
  },
  notice(message, tone = "info") {
    const box = this.$("notice");
    this.$("notice-text").textContent = message || "";
    box.hidden = !message;
    box.className = tone === true ? "error" : tone === "error" || tone === "success" ? tone : "";
  },
  async action(fn) {
    try {
      await fn();
    } catch (e) {
      this.notice(e?.message || String(e), "error");
      console.error(e);
    }
  },
  triggerSelectCurrent(options = {}) {
    return this.action(() => this.selectCurrent(options));
  },
  resolveController() {
    if (window.arguments?.[0]?.controller) return window.arguments[0].controller;
    if (window.top?.Zotero?.PaperQuestions) return window.top.Zotero.PaperQuestions;
    if (window.parent?.Zotero?.PaperQuestions) return window.parent.Zotero.PaperQuestions;
    try {
      const mainWin = Services.wm.getMostRecentWindow("navigator:browser");
      if (mainWin?.Zotero?.PaperQuestions) return mainWin.Zotero.PaperQuestions;
    } catch {}
    return null;
  },
  async init() {
    const params = new URLSearchParams(window.location.search);
    this.isSidebar = params.get("embed") === "sidebar";
    if (this.isSidebar) {
      document.body.classList.add("embed-sidebar");
      this.sidebarCollapsed = true;
    }

    const args = window.arguments?.[0] || {};
    this.controller = this.resolveController();
    if (!this.controller) throw new Error("未能连接到问读控制器，请重启 Zotero 后重试");
    this.core = this.controller.core;
    this.categories = this.core.categories;

    this.$("notice-close").onclick = () => this.notice("");

    // Sidebar-only controls
    this.$("toggle-follow").hidden = !this.isSidebar;
    this.$("popout-window").hidden = !this.isSidebar;
    this.$("close-sidebar").hidden = !this.isSidebar;

    this.$("toggle-follow").onclick = () => this.action(async () => {
      const next = !this.controller.state.settings.autoFollow;
      await this.controller.setAutoFollow(next);
      this.notice(next ? "已开启自动跟随：切换 PDF 时同步显示对应解读。" : "已锁定当前视图：切换 PDF 时不再自动跳走。");
    });
    this.$("popout-window").onclick = () => this.action(() => this.controller.openWorkbench(false));
    this.$("close-sidebar").onclick = () => this.controller.closeSidebar(window.top || undefined);

    // Active unimported PDF banner
    this.$("active-pdf-dismiss").onclick = () => {
      this.dismissedBannerID = this.controller.activeContext?.candidateDocID || null;
      this.$("active-pdf-banner").hidden = true;
    };
    this.$("active-pdf-import").onclick = () => this.action(async () => {
      const ctx = this.controller.activeContext;
      if (!ctx?.itemID) return;
      const { primary } = await this.controller.importZoteroItems([ctx.itemID]);
      this.docID = primary.id;
      this.view = "reader";
      this.$("active-pdf-banner").hidden = true;
      this.render();
      this.notice(`已导入「${this.displayTitle(primary)}」，正在速览分析…`);
      const wasBusy = Boolean(this.controller.job);
      const summary = await this.controller.enqueueAnalysis([primary.id]);
      if (!wasBusy) this.reportQueueSummary(summary);
    });

    // Directory toggle + backdrop close
    this.$("toggle-sidebar").onclick = () => {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      this.updateLayoutVisibility();
    };
    this.$("drawer-backdrop").onclick = () => {
      this.sidebarCollapsed = true;
      this.updateLayoutVisibility();
    };

    // View switcher
    for (const btn of document.querySelectorAll("#view-switcher [data-view]")) {
      btn.onclick = () => {
        this.view = btn.dataset.view;
        if (this.isSidebar) this.sidebarCollapsed = true;
        this.render();
      };
    }

    // Global Search
    const globalSearch = this.$("global-search");
    const clearBtn = this.$("global-search-clear");
    globalSearch.addEventListener("input", () => {
      const hasVal = Boolean(globalSearch.value.trim());
      clearBtn.hidden = !hasVal;
      this.searchRenderLimit = 80;
      if (hasVal && this.view !== "search") {
        this.view = "search";
        this.searchSubmode = "items";
      }
      this.render();
    });
    clearBtn.onclick = () => {
      globalSearch.value = "";
      clearBtn.hidden = true;
      this.searchRenderLimit = 80;
      this.render();
      globalSearch.focus();
    };

    window.addEventListener("keydown", ev => {
      if (ev.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName) && !document.querySelector("dialog[open]")) {
        ev.preventDefault();
        globalSearch.focus();
        globalSearch.select();
      } else if (ev.key === "Escape" && this.isSidebar && !this.sidebarCollapsed && !document.querySelector("dialog[open]")) {
        this.sidebarCollapsed = true;
        this.updateLayoutVisibility();
      }
    });

    // Model Picker & Settings & Import
    this.$("quick-engine-btn").onclick = () => this.action(() => this.openModelPicker({ forSettings: false }));
    this.$("setting-pick-model").onclick = () => this.action(() => {
      this.rememberAgentDraft();
      return this.openModelPicker({ forSettings: true, agent: this.draftAgent });
    });
    this.$("picker-close").onclick = () => this.$("model-picker-dialog").close();
    this.$("picker-search").addEventListener("input", () => this.renderModelPickerList());
    for (const btn of document.querySelectorAll("#picker-agent-group [data-picker-agent]")) {
      btn.onclick = () => this.action(async () => {
        this.pickerState.agent = btn.dataset.pickerAgent;
        this.$("picker-search").value = "";
        await this.loadModelPickerList();
      });
    }
    this.$("picker-fetch-api").onclick = () => this.action(() => this.fetchRemoteApiModelsIntoPicker());
    this.$("picker-custom-apply").onclick = () => this.action(() => this.applyCustomPickedModel());
    this.$("picker-custom-input").addEventListener("keydown", ev => {
      if (ev.key === "Enter" && !ev.isComposing) {
        ev.preventDefault();
        this.action(() => this.applyCustomPickedModel());
      }
    });
    this.$("picker-open-settings").onclick = () => {
      this.$("model-picker-dialog").close();
      if (!this.$("settings-dialog").open) this.openSettings();
    };
    this.$("settings-open").onclick = () => this.openSettings();
    const openPicker = () => this.action(() => this.openImportPicker());
    this.$("open-import").onclick = openPicker;
    this.$("empty-import-btn").onclick = openPicker;

    // Sidebar directory search & filters
    this.$("sidebar-search").addEventListener("input", () => this.renderSidebar());
    for (const btn of document.querySelectorAll("#sidebar-filter-group [data-doc-filter]")) {
      btn.onclick = () => {
        this.docFilter = btn.dataset.docFilter;
        for (const b of document.querySelectorAll("#sidebar-filter-group [data-doc-filter]")) {
          const on = b.dataset.docFilter === this.docFilter;
          b.classList.toggle("active", on);
          b.setAttribute("aria-checked", String(on));
        }
        this.renderSidebar();
      };
    }
    this.$("reveal-data").onclick = () => this.action(() => this.controller.revealDataDir());

    // Paper actions
    this.$("paper-open-pdf").onclick = () => this.action(() => {
      if (this.docID) return this.controller.openEvidence(this.docID);
    });
    for (const btn of document.querySelectorAll("#analysis-mode-group [data-mode]")) {
      btn.onclick = () => this.action(async () => {
        const mode = btn.dataset.mode;
        if (mode === this.controller.analysisMode()) return;
        await this.controller.setAnalysisMode(mode);
        this.notice(mode === "skim" ? "已切换为【全文解读】模式。" : "已切换为【分批精读】模式（适合超长文献）。", "success");
      });
    }
    this.$("analyze").onclick = () => this.action(async () => {
      if (!this.docID) return;
      const targetID = this.docID;
      const wasBusy = Boolean(this.controller.job);
      this.notice(wasBusy ? "已加入分析队列。" : "正在分析这篇论文…");
      const summary = await this.controller.enqueueAnalysis([targetID]);
      if (!wasBusy) this.reportQueueSummary(summary);
    });
    this.$("cancel").onclick = () => {
      this.controller.cancel();
      this.notice("已停止任务并清空队列，已完成内容已保留。");
    };
    this.$("purge-stale").onclick = () => this.action(async () => {
      if (!this.docID) return;
      if (!window.confirm("确定清理这篇论文中的“旧轮次”历史记录吗？")) return;
      const removed = await this.controller.purgeStaleRows(this.docID);
      if (removed) this.notice(`已清理 ${removed} 条旧轮次记录。`, "success");
    });
    this.$("delete-doc").onclick = () => this.action(async () => {
      if (!this.docID) return;
      const doc = this.controller.state.documents[this.docID];
      if (!doc) return;
      if (!window.confirm(`确定从问读中移除「${this.displayTitle(doc)}」及其解读和缓存吗？（不会删除 Zotero 原文献与 PDF）`)) return;
      const idToRemove = this.docID;
      this.docID = null;
      await this.controller.deleteDocument(idToRemove);
      this.notice(`已移除「${this.displayTitle(doc)}」。`, "success");
    });

    // Paper inline status & export
    for (const btn of document.querySelectorAll("#paper-status-group [data-pstatus]")) {
      btn.onclick = () => {
        this.paperStatusFilter = btn.dataset.pstatus;
        this.renderPaperReader();
      };
    }
    this.$("paper-export-csv").onclick = () => this.action(() => this.doExportCurrentPaper("csv"));
    this.$("paper-export-json").onclick = () => this.action(() => this.doExportCurrentPaper("json"));

    // Follow-up Paper Q&A Chat composer
    const chatInput = this.$("chat-input");
    const autoResizeChat = () => {
      chatInput.style.height = "auto";
      chatInput.style.height = `${Math.min(110, Math.max(32, chatInput.scrollHeight))}px`;
    };
    chatInput.addEventListener("input", autoResizeChat);
    chatInput.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        this.action(() => this.sendChatMessage());
      }
    });
    this.$("chat-send").onclick = () => this.action(() => this.sendChatMessage());
    this.$("chat-stop").onclick = () => {
      this.controller.cancelChat();
      this.notice("已停止本次追问。");
    };
    this.$("chat-clear").onclick = () => this.action(async () => {
      if (!this.docID) return;
      if (!window.confirm("确定清空这篇论文的全部追问记录吗？")) return;
      await this.controller.clearChat(this.docID);
      this.notice("已清空本篇追问记录。", "success");
    });
    for (const btn of document.querySelectorAll("#chat-presets [data-chat-preset]")) {
      btn.onclick = () => this.action(() => this.sendChatMessage(btn.dataset.chatPreset));
    }

    // Search view controls
    for (const btn of document.querySelectorAll("#search-submode-group [data-submode]")) {
      btn.onclick = () => {
        this.searchSubmode = btn.dataset.submode;
        this.searchRenderLimit = 80;
        this.renderSearchView();
      };
    }
    for (const btn of document.querySelectorAll("#global-status-group [data-gstatus]")) {
      btn.onclick = () => {
        this.globalStatusFilter = btn.dataset.gstatus;
        this.searchRenderLimit = 80;
        this.renderSearchView();
      };
    }
    this.$("search-show-more").onclick = () => {
      this.searchRenderLimit += 100;
      this.renderSearchView();
    };
    this.$("export-csv").onclick = () => this.action(() => this.doExportGlobal("csv"));
    this.$("export-json").onclick = () => this.action(() => this.doExportGlobal("json"));

    // Edit row modal
    this.$("edit-row-close").onclick = () => this.$("edit-row-dialog").close();
    for (const btn of document.querySelectorAll("#edit-status-group [data-edit-status]")) {
      btn.onclick = () => {
        this.editStatus = btn.dataset.editStatus;
        this.updateEditStatusUI();
      };
    }
    this.$("edit-row-form").onsubmit = ev => { ev.preventDefault(); this.action(() => this.saveEditRow()); };
    this.$("edit-row-delete").onclick = () => this.action(async () => {
      if (!this.editingRef) return;
      if (!window.confirm("确定删除这条要点及其笔记吗？")) return;
      const { docID, rowID } = this.editingRef;
      this.$("edit-row-dialog").close();
      this.editingRef = null;
      await this.controller.deleteRow(docID, rowID);
      this.notice("已删除该要点。", "success");
    });

    // Import dialog controls
    this.$("import-close").onclick = () => this.$("import-dialog").close();
    this.$("import-refresh").onclick = () => this.action(() => this.refreshImportPicker());
    this.$("import-search").addEventListener("input", () => { this.importState.renderLimit = 200; this.renderImportList(); });
    this.$("import-only-pdf").onclick = () => { this.importState.onlyPDF = !this.importState.onlyPDF; this.importState.renderLimit = 200; this.updateImportToggleUI(); this.renderImportList(); };
    this.$("import-hide-imported").onclick = () => { this.importState.hideImported = !this.importState.hideImported; this.importState.renderLimit = 200; this.updateImportToggleUI(); this.renderImportList(); };
    this.$("import-include-sub").onclick = () => this.action(async () => { this.importState.includeSubcollections = !this.importState.includeSubcollections; this.updateImportToggleUI(); await this.loadImportItems(); });
    this.$("import-select-all").onclick = () => { for (const item of this.importState.filtered) { if (item.pdfCount > 0) this.importState.selectedIDs.add(item.itemID); } this.renderImportList(); };
    this.$("import-clear-selection").onclick = () => { this.importState.selectedIDs.clear(); this.renderImportList(); };
    this.$("import-show-more").onclick = () => { this.importState.renderLimit += 200; this.renderImportList(); };
    this.$("import-only-btn").onclick = () => this.action(() => this.confirmImport(false));
    this.$("import-and-analyze-btn").onclick = () => this.action(() => this.confirmImport(true));

    // Settings dialog controls
    this.$("settings-close").onclick = () => this.$("settings-dialog").close();
    this.$("pick-agent").onclick = () => this.action(async () => {
      const path = await this.controller.pickFile(window, { title: "选择 Agent CLI 可执行文件" });
      if (path) this.$("setting-path").value = path;
    });
    for (const btn of document.querySelectorAll("#setting-agent-group [data-setting-agent]")) {
      btn.onclick = () => { this.rememberAgentDraft(); this.showAgentDraft(btn.dataset.settingAgent); };
    }
    for (const btn of document.querySelectorAll("#api-preset-group [data-api-base]")) {
      btn.onclick = () => {
        this.$("setting-api-base").value = btn.dataset.apiBase;
        this.$("setting-model").value = btn.dataset.apiModel;
        this.rememberAgentDraft();
      };
    }
    this.$("setting-skip-refs").onclick = () => {
      if (!this.settingsDraft) return;
      this.settingsDraft.skipReferences = !(this.settingsDraft.skipReferences !== false);
      const on = this.settingsDraft.skipReferences;
      const el = this.$("setting-skip-refs");
      el.classList.toggle("active", on);
      el.setAttribute("aria-pressed", String(on));
    };
    this.$("setting-auto-analyze").onclick = () => {
      if (!this.settingsDraft) return;
      this.settingsDraft.autoAnalyzeOnImport = !(this.settingsDraft.autoAnalyzeOnImport !== false);
      const on = this.settingsDraft.autoAnalyzeOnImport;
      const el = this.$("setting-auto-analyze");
      el.classList.toggle("active", on);
      el.setAttribute("aria-pressed", String(on));
    };
    this.$("settings-form").onsubmit = event => { event.preventDefault(); this.action(() => this.saveSettings(true)); };
    this.$("check-connection").onclick = () => this.action(async () => {
      const box = this.$("connection-status");
      box.hidden = false;
      box.className = "connection-box";
      box.textContent = "正在保存设置并检查连接…";
      this.$("check-connection").disabled = true;
      try {
        await this.saveSettings(false);
        box.textContent = await this.controller.checkConnection();
      } catch (e) {
        box.className = "connection-box error";
        box.textContent = e?.message || String(e);
        throw e;
      } finally {
        this.$("check-connection").disabled = false;
      }
    });

    this.unsubscribe = this.controller.subscribe(() => this.render());
    this.unsubscribeContext = this.controller.subscribeContext(ctx => this.applyActiveContext(ctx));
    window.addEventListener("unload", () => {
      this.unsubscribe?.();
      this.unsubscribeContext?.();
    });

    this.ready = true;
    const docs = this.controller.documents();
    if (docs.length && !this.docID) {
      this.docID = docs[docs.length - 1].id;
    }
    this.render();
    if (this.controller.loadError) this.notice(this.controller.loadError, "error");

    if (this.isSidebar) {
      await this.controller.syncActiveContext(window.top || undefined).catch(() => {});
    }

    const pending = this.controller.pendingSelectOptions;
    this.controller.pendingSelectOptions = null;
    if (args.selectCurrent || pending) {
      await this.action(() => this.selectCurrent(pending || args.selectOptions || {}));
    }
  },
  applyActiveContext(ctx) {
    if (!this.isSidebar) return;
    const followOn = this.controller.state.settings.autoFollow !== false;
    const banner = this.$("active-pdf-banner");

    if (!ctx) {
      banner.hidden = true;
      return;
    }
    if (ctx.imported && ctx.docID) {
      banner.hidden = true;
      if ((followOn || ctx.force) && (this.docID !== ctx.docID || ctx.force)) {
        this.docID = ctx.docID;
        this.view = "reader";
        this.paperStatusFilter = "";
        this.paperTagFilter = "";
        this.sidebarCollapsed = true;
        this.render();
        this.$("reader-scroll").scrollTop = 0;
      }
      return;
    }

    // Active Zotero PDF not yet imported into 问读
    if ((followOn || ctx.force) && ctx.candidateDocID !== this.dismissedBannerID) {
      this.$("active-pdf-title").textContent = ctx.title;
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
  },
  reportQueueSummary(summary) {
    if (!summary) return;
    if (summary.cancelled) this.notice("分析任务已停止，已完成内容已保存。");
    else if (summary.failed && summary.completed) this.notice(`队列完成：成功 ${summary.completed} 篇，失败 ${summary.failed} 篇。`, "error");
    else if (summary.failed) this.notice(summary.errors?.[0]?.message || "分析失败，请检查引擎设置。", "error");
    else if (summary.completed > 1) this.notice(`全部 ${summary.completed} 篇论文分析完成。`, "success");
    else if (summary.completed === 1) this.notice("论文解读已完成。", "success");
  },
  updateLayoutVisibility() {
    const shell = this.$("workspace-shell");
    const isReader = this.view === "reader";
    const collapsed = !isReader || this.sidebarCollapsed;
    shell.classList.toggle("sidebar-collapsed", collapsed);
    this.$("drawer-backdrop").hidden = !(this.isSidebar && isReader && !this.sidebarCollapsed);
    this.$("toggle-sidebar").hidden = !isReader;
    this.$("reader-pane").hidden = !isReader;
    this.$("search-pane").hidden = isReader;
    for (const btn of document.querySelectorAll("#view-switcher [data-view]")) {
      const on = btn.dataset.view === this.view;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    }
  },
  render() {
    const docs = this.controller.documents();
    if (this.docID && !this.controller.state.documents[this.docID]) {
      this.docID = docs.length ? docs[docs.length - 1].id : null;
    } else if (!this.docID && docs.length) {
      this.docID = docs[docs.length - 1].id;
    }

    const settings = this.controller.agents.migrate(this.controller.state.settings);
    const activeAgent = settings.agent || "dsh";
    const configuredModel = String(settings.models[activeAgent] || "").trim();
    let badgeText = "";
    if (activeAgent === "dsh") {
      const eff = configuredModel || this.controller._lastDesktopDshModel || "";
      if (eff.startsWith("workbuddy/") || eff.startsWith("workbuddy-global/")) {
        badgeText = `WB · ${eff.split("/").slice(1).join("/")}`;
      } else if (eff.includes("/")) {
        badgeText = `DSH · ${eff.split("/").slice(1).join("/")}`;
      } else {
        badgeText = eff ? `DSH · ${eff}` : "DSH · 跟随桌面";
      }
    } else if (activeAgent === "api") {
      const shortM = configuredModel.includes("/") ? configuredModel.split("/").pop() : (configuredModel || "未设模型");
      badgeText = `API · ${shortM}`;
    } else if (activeAgent === "codex") {
      badgeText = `Codex · ${configuredModel || "默认"}`;
    } else {
      badgeText = `AGY · ${configuredModel || "默认"}`;
    }
    this.$("quick-engine-label").textContent = `${badgeText} ▾`;
    this.$("quick-engine-btn").title = `当前引擎与模型：${badgeText}（点击切换）`;
    this.$("tab-total-count").textContent = String(docs.length);

    if (this.isSidebar) {
      const followOn = this.controller.state.settings.autoFollow !== false;
      const followBtn = this.$("toggle-follow");
      followBtn.classList.toggle("active", followOn);
      followBtn.textContent = followOn ? "跟随:开" : "跟随:关";
    }

    this.updateLayoutVisibility();
    if (this.view === "reader") {
      this.renderSidebar();
      this.renderPaperReader();
    } else {
      this.renderSearchView();
    }
  },

  /* ==================== Left Directory ==================== */
  renderSidebar() {
    const docs = this.controller.documents();
    this.$("sidebar-all-count").textContent = String(docs.length);
    this.$("library-empty").hidden = Boolean(docs.length);
    this.$("sidebar-footer-meta").textContent = `${docs.length} 篇论文`;

    const queryTerms = String(this.$("sidebar-search").value || "").trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const filtered = docs.slice().reverse().filter(doc => {
      if (this.docFilter === "unread" && !doc.rows.some(r => r.status !== "已理解")) return false;
      if (this.docFilter === "pending" && doc.analysis?.status === "complete" && doc.rows.length > 0) return false;
      if (queryTerms.length) {
        const hay = [doc.titleZh || "", doc.title || "", doc.authors || "", doc.year || "", doc.paperType || ""].join("\n").toLowerCase();
        if (!queryTerms.every(t => hay.includes(t))) return false;
      }
      return true;
    });

    const list = this.$("document-list");
    list.replaceChildren();
    const frag = document.createDocumentFragment();
    for (const doc of filtered) {
      const btn = this.text("button", "", "doc-item" + (this.docID === doc.id ? " active" : ""));
      btn.type = "button";
      btn.appendChild(this.text("div", this.displayTitle(doc), "doc-item-title"));
      if (this.hasSeparateOrigTitle(doc)) {
        btn.appendChild(this.text("div", doc.title, "doc-item-sub"));
      }
      const meta = this.text("div", "", "doc-item-meta");
      const left = [doc.year || "—", `${doc.rows.length} 条`, doc.paperType || ""].filter(Boolean).join(" · ");
      let rightEl;
      if (this.controller.isQueued(doc.id)) rightEl = this.text("span", "排队中", "doc-queue-text");
      else if (["running", "extracting"].includes(doc.analysis?.status)) rightEl = this.text("span", "分析中", "doc-queue-text");
      else if (doc.analysis?.status === "error") rightEl = this.text("span", "出错", "doc-state-text err");
      else if (doc.analysis?.status === "paused") rightEl = this.text("span", "暂停", "doc-state-text err");
      else rightEl = this.text("span", "", "doc-state-text");
      meta.append(this.text("span", left), rightEl);
      btn.appendChild(meta);
      btn.onclick = () => {
        this.docID = doc.id;
        this.paperStatusFilter = "";
        this.paperTagFilter = "";
        if (this.isSidebar) this.sidebarCollapsed = true;
        this.updateLayoutVisibility();
        this.renderSidebar();
        this.renderPaperReader();
        this.$("reader-scroll").scrollTop = 0;
      };
      frag.appendChild(btn);
    }
    list.appendChild(frag);
  },

  /* ==================== View 1: Minimalist Paper Reader ==================== */
  renderPaperReader() {
    const doc = this.docID ? this.controller.state.documents[this.docID] : null;
    const hasDoc = Boolean(doc);
    this.$("reader-onboarding").hidden = hasDoc;
    this.$("paper-article").hidden = !hasDoc;
    this.$("chat-composer").hidden = !hasDoc;
    if (!doc) return;

    this.$("paper-title-primary").textContent = this.displayTitle(doc);
    const origEl = this.$("paper-title-secondary");
    if (this.hasSeparateOrigTitle(doc)) {
      origEl.hidden = false;
      origEl.textContent = doc.title;
    } else {
      origEl.hidden = true;
    }

    const typeBadge = this.$("paper-type-badge");
    if (doc.paperType) {
      typeBadge.hidden = false;
      typeBadge.textContent = doc.paperType;
    } else {
      typeBadge.hidden = true;
    }

    const metaParts = [doc.authors || "作者未记录", doc.year || "", doc.analysis?.totalPages ? `${doc.analysis.totalPages} 页` : ""].filter(Boolean);
    this.$("paper-meta-text").textContent = metaParts.join(" · ");

    const engBadge = this.$("paper-engine-badge");
    if (doc.analysis?.engine) {
      engBadge.hidden = false;
      const mLabel = doc.analysis.mode === "deep" ? "分批精读" : doc.analysis.mode === "skim" ? "全文解读" : "";
      engBadge.textContent = mLabel ? `· ${mLabel}` : "";
    } else {
      engBadge.hidden = true;
    }

    const job = this.controller.job;
    const queueLen = this.controller.queue.length;
    const busy = Boolean(job || this.controller.connectionJob || queueLen);
    const activeMode = this.controller.analysisMode();
    for (const btn of document.querySelectorAll("#analysis-mode-group [data-mode]")) {
      const on = btn.dataset.mode === activeMode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", String(on));
      btn.disabled = busy;
    }

    const isRunning = Boolean(job?.documentID === doc.id);
    const isQueued = this.controller.isQueued(doc.id);
    this.$("analyze").disabled = isRunning || isQueued || Boolean(this.controller.connectionJob) || Boolean(this.controller.loadError);
    if (isRunning) this.$("analyze").textContent = "解读中…";
    else if (isQueued) this.$("analyze").textContent = "排队中";
    else if (job) this.$("analyze").textContent = "加入队列";
    else if (doc.analysis?.status === "complete") this.$("analyze").textContent = activeMode === "deep" ? "分批精读" : "重新解读";
    else this.$("analyze").textContent = activeMode === "skim" ? "开始解读" : "分批精读";

    this.$("cancel").hidden = !busy;
    this.$("delete-doc").hidden = isRunning;
    this.$("purge-stale").hidden = !doc.rows.some(r => r.stale) || busy;

    // Progress panel only visible while actively running / paused / error
    const progressDoc = job ? this.controller.state.documents[job.documentID] : doc;
    const analysis = progressDoc?.analysis;
    const showProgress = Boolean(analysis && ["extracting", "running", "paused", "error"].includes(analysis.status));
    const panel = this.$("analysis-panel");
    panel.hidden = !showProgress;
    if (showProgress) {
      this.$("analysis-status").textContent = analysis.message || "";
      const done = analysis.completed?.length || 0;
      const total = analysis.total || 0;
      const qNote = queueLen ? ` · 队列 ${queueLen} 篇` : "";
      this.$("analysis-coverage").textContent = total ? `${done}/${total} 批${qNote}` : qNote;
      this.$("analysis-progress").max = total || 1;
      this.$("analysis-progress").value = done;
      const sparse = analysis.sparsePages || [];
      const warn = this.$("analysis-warning");
      warn.hidden = !sparse.length;
      if (sparse.length) warn.textContent = `第 ${sparse.join("、")} 页文字较少（可能为图表或扫描页）。`;
    }

    const renderKeywordsInto = (container, kws) => {
      container.replaceChildren();
      container.hidden = !kws.length;
      for (const kw of kws) {
        const chip = this.text("button", kw, "kw-link");
        chip.type = "button";
        chip.onclick = () => this.searchForKeyword(kw);
        container.appendChild(chip);
      }
    };

    // Free-form Overview (v0.7.0+) vs Legacy Structured 4-Section Brief
    const hasLegacyBrief = Boolean(doc.brief && (doc.tldr || doc.brief.findings));
    const overviewSec = this.$("overview-section");
    const briefSec = this.$("brief-section");
    if (hasLegacyBrief) {
      overviewSec.hidden = true;
      briefSec.hidden = false;
      this.$("brief-tldr-text").textContent = doc.tldr || "";
      const setStructured = (id, val) => {
        const el = this.$(id);
        el.replaceChildren(this.renderStructuredText(val || "—", []));
      };
      setStructured("brief-bg", doc.brief.background);
      setStructured("brief-method", doc.brief.method);
      setStructured("brief-findings", doc.brief.findings);
      setStructured("brief-limitations", doc.brief.limitations);
      renderKeywordsInto(this.$("brief-keywords"), doc.keywords || []);
    } else if (doc.tldr || (doc.keywords && doc.keywords.length)) {
      briefSec.hidden = true;
      overviewSec.hidden = false;
      const ovBody = this.$("overview-body");
      ovBody.replaceChildren(this.renderMarkdown(doc.tldr || "", []));
      ovBody.hidden = !doc.tldr;
      renderKeywordsInto(this.$("overview-keywords"), doc.keywords || []);
    } else {
      briefSec.hidden = true;
      overviewSec.hidden = true;
    }

    // Native Declarative Paper Visualizations (v0.9.0+)
    const visSec = this.$("visuals-section");
    visSec.replaceChildren();
    const visFrag = this.renderVisualFigures(doc.visuals, doc.id);
    visSec.hidden = !visFrag;
    if (visFrag) visSec.appendChild(visFrag);

    // Paper inline filters (only non-empty tags that actually exist on this paper)
    const allRows = doc.rows || [];
    this.$("paper-filter-bar").hidden = allRows.length === 0;
    if (allRows.length) {
      let unread = 0, doneCount = 0, review = 0;
      const tagCounts = new Map();
      for (const r of allRows) {
        if (r.status === "已理解") doneCount++;
        else if (r.status === "待核对") review++;
        else unread++;
        if (r.category && r.category.trim()) {
          tagCounts.set(r.category, (tagCounts.get(r.category) || 0) + 1);
        }
      }
      this.$("pstat-all").textContent = String(allRows.length);
      this.$("pstat-unread").textContent = String(unread);
      this.$("pstat-done").textContent = String(doneCount);
      this.$("pstat-review").textContent = String(review);
      for (const b of document.querySelectorAll("#paper-status-group [data-pstatus]")) {
        const on = b.dataset.pstatus === this.paperStatusFilter;
        b.classList.toggle("active", on);
        b.setAttribute("aria-checked", String(on));
      }

      const tagGroup = this.$("paper-tag-group");
      tagGroup.replaceChildren();
      if (tagCounts.size > 1) {
        for (const [tag, count] of tagCounts.entries()) {
          const active = this.paperTagFilter === tag;
          const btn = this.text("button", `${tag} ${count}`, "filter-btn" + (active ? " active" : ""));
          btn.type = "button";
          btn.onclick = () => { this.paperTagFilter = active ? "" : tag; this.renderPaperReader(); };
          tagGroup.appendChild(btn);
        }
      }
    }

    const filteredRows = allRows.filter(r => {
      if (this.paperStatusFilter && (r.status || "未读") !== this.paperStatusFilter) return false;
      if (this.paperTagFilter && r.category !== this.paperTagFilter) return false;
      return true;
    });

    // Compact clickable chapter outline when >= 3 sections exist (plus quick jump to chat)
    const toc = this.$("section-toc");
    toc.replaceChildren();
    const chatTurns = Math.ceil((doc.chat?.length || 0) / 2);
    toc.hidden = filteredRows.length < 3 && chatTurns === 0;
    if (!toc.hidden) {
      toc.appendChild(this.text("span", "章节目录", "toc-label"));
      const tocList = this.text("div", "", "toc-links");
      filteredRows.forEach((row, idx) => {
        const link = this.text("button", "", "toc-link");
        link.type = "button";
        link.append(
          this.text("span", String(idx + 1).padStart(2, "0"), "toc-num"),
          this.text("span", row.question, "toc-text")
        );
        link.onclick = () => {
          document.getElementById(`sec-${row.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        };
        tocList.appendChild(link);
      });
      if (chatTurns > 0) {
        const chatLink = this.text("button", "", "toc-link toc-link-chat");
        chatLink.type = "button";
        chatLink.append(
          this.text("span", "Q&A", "toc-num"),
          this.text("span", `追问记录 (${chatTurns})`, "toc-text")
        );
        chatLink.onclick = () => {
          this.$("chat-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
        };
        tocList.appendChild(chatLink);
      }
      toc.appendChild(tocList);
    }

    const stream = this.$("insight-stream");
    stream.replaceChildren();
    this.$("paper-empty-rows").hidden = filteredRows.length > 0;
    if (!filteredRows.length) {
      this.$("paper-empty-msg").textContent = allRows.length
        ? "当前筛选条件下没有匹配章节。"
        : "这篇论文尚未生成解读，点击上方“开始解读”即可开始，或直接在下方输入问题追问。";
    } else {
      const frag = document.createDocumentFragment();
      filteredRows.forEach((row, idx) => {
        frag.appendChild(this.buildInsightEntry(doc, row, { showPaperLink: false, terms: [], index: idx + 1 }));
      });
      stream.appendChild(frag);
    }

    this.renderPaperChat(doc);
  },
  renderPaperChat(doc) {
    const msgs = Array.isArray(doc.chat) ? doc.chat : [];
    const chatJob = this.controller.chatJob;
    const isChattingThis = Boolean(chatJob?.documentID === doc.id);
    const isChatBusy = Boolean(chatJob || this.controller.connectionJob);

    const sec = this.$("chat-section");
    sec.hidden = msgs.length === 0 && !isChattingThis;
    const turnCount = Math.ceil(msgs.length / 2);
    this.$("chat-count").textContent = String(turnCount);
    this.$("chat-clear").hidden = msgs.length === 0 || isChattingThis;

    const list = this.$("chat-messages");
    list.replaceChildren();
    const frag = document.createDocumentFragment();

    for (const msg of msgs) {
      if (msg.role === "user") {
        const item = this.text("div", "", "chat-msg chat-msg-user");
        item.appendChild(this.text("div", msg.text, "chat-user-text"));
        frag.appendChild(item);
        continue;
      }

      const item = this.text("div", "", "chat-msg chat-msg-assistant");
      item.appendChild(this.renderMarkdown(msg.text || "", []));
      const chatVis = this.renderVisualFigures(msg.visuals, doc.id);
      if (chatVis) {
        const vWrap = this.text("div", "", "inline-visuals");
        vWrap.appendChild(chatVis);
        item.appendChild(vWrap);
      }

      const foot = this.text("div", "", "chat-msg-foot");
      const evs = Array.isArray(msg.evidence) ? msg.evidence : [];
      if (evs.length) {
        const uniquePages = [...new Set(evs.map(e => e.page))];
        for (const page of uniquePages) {
          const evForPage = evs.find(e => e.page === page);
          const jump = this.text("button", `PDF 第 ${page} 页 ↗`, "page-link");
          jump.type = "button";
          jump.onclick = () => this.action(() => this.controller.openEvidence(doc.id, evForPage));
          foot.appendChild(jump);
        }

        const isExpanded = this.expandedQuotes.has(msg.id);
        const toggleBtn = this.text("button", isExpanded ? "收起原文" : `查看原文摘录 (${evs.length})`, "text-button muted-link");
        toggleBtn.type = "button";
        const drawer = this.text("div", "", "evidence-drawer");
        drawer.hidden = !isExpanded;
        for (const ev of evs) {
          const qItem = this.text("div", "", "evidence-quote-item");
          qItem.appendChild(this.text("span", `PDF 第 ${ev.page} 页 · ${ev.located ? "已定位" : "待核对"}`, "evidence-quote-meta" + (ev.located ? "" : " warn")));
          qItem.appendChild(this.text("blockquote", ev.quote, "evidence-quote"));
          drawer.appendChild(qItem);
        }
        toggleBtn.onclick = () => {
          const nowOpen = drawer.hidden;
          drawer.hidden = !nowOpen;
          if (nowOpen) this.expandedQuotes.add(msg.id);
          else this.expandedQuotes.delete(msg.id);
          toggleBtn.textContent = nowOpen ? "收起原文" : `查看原文摘录 (${evs.length})`;
        };
        foot.appendChild(toggleBtn);
        item.append(foot, drawer);
      } else {
        item.appendChild(foot);
      }

      const saveBtn = this.text("button", msg.savedAsRow ? "已存入正文" : "存入正文", "text-button muted-link");
      saveBtn.type = "button";
      saveBtn.disabled = Boolean(msg.savedAsRow);
      saveBtn.onclick = () => this.action(async () => {
        await this.controller.saveChatMessageAsRow(doc.id, msg.id);
        this.notice("已将该条追问回答存入正文解读列表。", "success");
      });
      foot.appendChild(saveBtn);

      if (msg.agent?.model) {
        foot.appendChild(this.text("span", msg.agent.model, "chat-model-meta"));
      }
      frag.appendChild(item);
    }

    if (isChattingThis) {
      const pending = this.text("div", "", "chat-msg chat-msg-pending");
      pending.textContent = chatJob.status || "正在阅读原文并组织回答…";
      frag.appendChild(pending);
    }
    list.appendChild(frag);

    // Docked composer state
    this.$("chat-presets").hidden = msgs.length > 0 || isChatBusy;
    const statusLine = this.$("chat-status-line");
    statusLine.hidden = !isChattingThis;
    if (isChattingThis) statusLine.textContent = chatJob.status || "正在回答…";

    const input = this.$("chat-input");
    input.disabled = isChatBusy || Boolean(this.controller.loadError);
    this.$("chat-send").hidden = isChattingThis;
    this.$("chat-send").disabled = isChatBusy || Boolean(this.controller.loadError);
    this.$("chat-stop").hidden = !isChattingThis;
  },
  async sendChatMessage(presetText = null) {
    if (!this.docID) return;
    const input = this.$("chat-input");
    const text = String(presetText !== null ? presetText : input.value).trim();
    if (!text) return;
    const targetDocID = this.docID;
    input.value = "";
    input.style.height = "auto";
    const scrollToChat = () => {
      const scroller = this.$("reader-scroll");
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    };
    const promise = this.controller.askPaper(targetDocID, text);
    scrollToChat();
    try {
      await promise;
      scrollToChat();
    } catch (e) {
      if (!input.value) {
        input.value = text;
        input.style.height = "auto";
        input.style.height = `${Math.min(110, Math.max(32, input.scrollHeight))}px`;
      }
      throw e;
    }
  },

  buildInsightEntry(doc, row, { showPaperLink = false, terms = [], index = null } = {}) {
    const status = row.status || "未读";
    const entry = this.text("article", "", "insight-entry");
    if (!showPaperLink && row.id) entry.id = `sec-${row.id}`;

    // Tier 1: Quiet step index + optional tag + bold title + clean status toggle + edit
    const head = this.text("div", "", "entry-head");
    const titleWrap = this.text("div", "", "entry-title-wrap");

    const kickerRow = this.text("div", "", "entry-kicker-row");
    if (!showPaperLink && Number.isInteger(index)) {
      kickerRow.appendChild(this.text("span", String(index).padStart(2, "0"), "entry-index"));
    }
    if (row.category && row.category.trim()) {
      kickerRow.appendChild(this.text("span", row.category, "quiet-tag"));
    }
    if (row.stale) kickerRow.appendChild(this.text("span", "旧轮次", "stale-label"));
    if (showPaperLink) {
      const pLink = this.text("button", "", "paper-source-link");
      pLink.type = "button";
      pLink.appendChild(this.formatInline(`${this.displayTitle(doc)}${doc.year ? " (" + doc.year + ")" : ""}`, terms));
      pLink.onclick = () => {
        this.docID = doc.id;
        this.view = "reader";
        this.paperStatusFilter = "";
        this.paperTagFilter = "";
        this.render();
      };
      kickerRow.appendChild(pLink);
    }

    const titleEl = this.text("h3", "", "entry-title");
    titleEl.appendChild(this.formatInline(row.question, terms));
    if (kickerRow.childNodes.length) titleWrap.append(kickerRow, titleEl);
    else titleWrap.append(titleEl);

    const actions = this.text("div", "", "entry-head-actions");
    const nextStatusMap = { "未读": "已理解", "已理解": "待核对", "待核对": "未读" };
    const statusCls = status === "已理解" ? " s-done" : status === "待核对" ? " s-review" : "";
    const statusBtn = this.text("button", status, "status-cycle-btn" + statusCls);
    statusBtn.type = "button";
    statusBtn.title = `点击切换状态（当前：${status} → ${nextStatusMap[status] || "已理解"}）`;
    statusBtn.onclick = () => {
      const next = nextStatusMap[status] || "已理解";
      this.action(() => this.controller.updateRow(doc.id, row.id, { status: next }));
    };
    const editBtn = this.text("button", "编辑", "text-button muted-link");
    editBtn.type = "button";
    editBtn.onclick = () => this.openEditRow(doc, row);
    actions.append(statusBtn, editBtn);

    head.append(titleWrap, actions);
    entry.appendChild(head);

    // Tier 2: Detailed Markdown body (or structured fallback for legacy rows)
    entry.appendChild(this.renderBodyContent(row, terms));
    const rowVis = this.renderVisualFigures(row.visuals, doc.id);
    if (rowVis) {
      const vWrap = this.text("div", "", "inline-visuals");
      vWrap.appendChild(rowVis);
      entry.appendChild(vWrap);
    }

    // Tier 3: Quiet metadata line (Method / Object)
    const hasMethod = row.method && row.method !== "未报告";
    const hasObject = row.object && row.object !== "未报告";
    if (hasMethod || hasObject) {
      const metaLine = this.text("div", "", "entry-meta-line");
      if (hasMethod) {
        const s = document.createElement("span");
        s.append(this.text("strong", "方法 "), this.formatInline(row.method, terms));
        metaLine.appendChild(s);
      }
      if (hasObject) {
        const s = document.createElement("span");
        s.append(this.text("strong", "对象 "), this.formatInline(row.object, terms));
        metaLine.appendChild(s);
      }
      entry.appendChild(metaLine);
    }

    // Personal Note
    if (row.note && row.note.trim()) {
      const note = this.text("div", "", "entry-note");
      note.append(this.text("strong", "笔记："), this.formatInline(row.note, terms));
      entry.appendChild(note);
    }

    // Tier 4: Compact Evidence Footer (PDF page links always visible; English quotes collapsed by default unless search matches)
    if (row.evidence?.length) {
      const quoteMatchesSearch = terms.length > 0 && row.evidence.some(ev =>
        terms.some(t => String(ev.quote || "").toLowerCase().includes(t))
      );
      const isExpanded = this.expandedQuotes.has(row.id) || quoteMatchesSearch;

      const foot = this.text("div", "", "entry-foot");
      const uniquePages = [...new Set(row.evidence.map(e => e.page))];
      for (const page of uniquePages) {
        const evForPage = row.evidence.find(e => e.page === page);
        const jump = this.text("button", `PDF 第 ${page} 页 ↗`, "page-link");
        jump.type = "button";
        jump.onclick = () => this.action(() => this.controller.openEvidence(doc.id, evForPage));
        foot.appendChild(jump);
      }

      const toggleQuoteBtn = this.text("button", isExpanded ? "收起原文" : `查看原文摘录 (${row.evidence.length})`, "text-button muted-link");
      toggleQuoteBtn.type = "button";
      const drawer = this.text("div", "", "evidence-drawer");
      drawer.hidden = !isExpanded;

      for (const ev of row.evidence) {
        const qItem = this.text("div", "", "evidence-quote-item");
        qItem.appendChild(this.text("span", `PDF 第 ${ev.page} 页 · ${ev.located ? "已定位" : "待核对"}`, "evidence-quote-meta" + (ev.located ? "" : " warn")));
        const bq = this.text("blockquote", "", "evidence-quote");
        bq.appendChild(this.formatInline(ev.quote, terms));
        qItem.appendChild(bq);
        drawer.appendChild(qItem);
      }

      toggleQuoteBtn.onclick = () => {
        const nowOpen = drawer.hidden;
        drawer.hidden = !nowOpen;
        if (nowOpen) this.expandedQuotes.add(row.id);
        else this.expandedQuotes.delete(row.id);
        toggleQuoteBtn.textContent = nowOpen ? "收起原文" : `查看原文摘录 (${row.evidence.length})`;
      };
      foot.appendChild(toggleQuoteBtn);
      entry.append(foot, drawer);
    }

    return entry;
  },

  /* ==================== View 2: Clean Cross-Paper Search ==================== */
  searchForKeyword(kw) {
    const input = this.$("global-search");
    input.value = kw;
    this.$("global-search-clear").hidden = false;
    this.view = "search";
    this.searchSubmode = "items";
    this.searchRenderLimit = 80;
    this.render();
  },
  renderSearchView() {
    const docs = this.controller.documents();
    const rawQuery = String(this.$("global-search").value || "").trim();
    const terms = rawQuery.toLowerCase().split(/\s+/u).filter(Boolean);

    const matchingDocs = docs.slice().reverse().filter(doc => {
      if (this.globalStatusFilter && !doc.rows.some(r => (r.status || "未读") === this.globalStatusFilter)) return false;
      if (!terms.length) return true;
      const hay = [
        doc.titleZh || "", doc.title || "", doc.authors || "", doc.year || "", doc.paperType || "",
        doc.tldr || "", doc.brief?.background || "", doc.brief?.method || "", doc.brief?.findings || "", doc.brief?.limitations || "",
        ...(doc.keywords || []),
        ...doc.rows.flatMap(r => [r.question, r.answer, r.category, r.method, r.object, r.note, ...(r.keywords || [])]),
        ...(doc.chat || []).map(m => m.text || "")
      ].join("\n").toLowerCase();
      return terms.every(t => hay.includes(t));
    });

    const baseEntries = this.core.filterRows(docs, { query: rawQuery, status: this.globalStatusFilter });
    const catCounts = new Map();
    for (const { row } of baseEntries) {
      if (row.category && row.category.trim()) catCounts.set(row.category, (catCounts.get(row.category) || 0) + 1);
    }
    const matchingEntries = this.globalCategoryFilter
      ? baseEntries.filter(({ row }) => row.category === this.globalCategoryFilter)
      : baseEntries;
    this.lastExportEntries = matchingEntries;

    this.$("overview-paper-count").textContent = String(matchingDocs.length);
    this.$("overview-item-count").textContent = String(matchingEntries.length);

    for (const b of document.querySelectorAll("#search-submode-group [data-submode]")) {
      const on = b.dataset.submode === this.searchSubmode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
    for (const b of document.querySelectorAll("#global-status-group [data-gstatus]")) {
      const on = b.dataset.gstatus === this.globalStatusFilter;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    }

    const catBar = this.$("global-cat-bar");
    catBar.hidden = this.searchSubmode !== "items" || catCounts.size === 0;
    if (!catBar.hidden) {
      catBar.replaceChildren();
      const allBtn = this.text("button", `全部 ${baseEntries.length}`, "filter-btn" + (!this.globalCategoryFilter ? " active" : ""));
      allBtn.type = "button";
      allBtn.onclick = () => { this.globalCategoryFilter = ""; this.searchRenderLimit = 80; this.renderSearchView(); };
      catBar.appendChild(allBtn);

      const sortedCats = [...catCounts.entries()].sort((a, b) => b[1] - a[1]);
      for (const [cat, cnt] of sortedCats.slice(0, 14)) {
        const active = this.globalCategoryFilter === cat;
        const btn = this.text("button", `${cat} ${cnt}`, "filter-btn" + (active ? " active" : ""));
        btn.type = "button";
        btn.onclick = () => { this.globalCategoryFilter = active ? "" : cat; this.searchRenderLimit = 80; this.renderSearchView(); };
        catBar.appendChild(btn);
      }
    }

    const container = this.$("search-results");
    container.replaceChildren();
    const moreWrap = this.$("search-more-wrap");

    if (this.searchSubmode === "papers") {
      this.$("search-results-meta").textContent = `${matchingDocs.length} 篇论文`;
      moreWrap.hidden = true;
      if (!matchingDocs.length) {
        container.appendChild(this.text("div", "没有匹配的论文。", "paper-empty-rows"));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const doc of matchingDocs) {
        const rowEl = this.text("article", "", "overview-row");
        const top = this.text("div", "", "overview-top");
        const metaLeft = [doc.paperType, doc.authors || "作者未记录", doc.year, `${doc.rows.length} 条要点`].filter(Boolean).join(" · ");
        const pdfBtn = this.text("button", "PDF ↗", "text-button");
        pdfBtn.type = "button";
        pdfBtn.onclick = ev => { ev.stopPropagation(); this.action(() => this.controller.openEvidence(doc.id)); };
        top.append(this.text("span", metaLeft), pdfBtn);
        rowEl.appendChild(top);

        const titleEl = this.text("div", "", "overview-title");
        titleEl.appendChild(this.formatInline(this.displayTitle(doc), terms));
        rowEl.appendChild(titleEl);

        if (this.hasSeparateOrigTitle(doc)) {
          const orig = this.text("div", "", "overview-orig");
          orig.appendChild(this.formatInline(doc.title, terms));
          rowEl.appendChild(orig);
        }

        if (doc.tldr) {
          const sum = this.text("div", "", "overview-summary");
          sum.appendChild(this.formatInline(doc.tldr, terms));
          rowEl.appendChild(sum);
        } else if (doc.rows.length) {
          const bWrap = this.text("div", "", "overview-bullets");
          for (const r of doc.rows.slice(0, 2)) {
            const b = document.createElement("div");
            b.appendChild(this.formatInline(`· ${r.question}`, terms));
            bWrap.appendChild(b);
          }
          rowEl.appendChild(bWrap);
        }

        rowEl.onclick = () => {
          this.docID = doc.id;
          this.view = "reader";
          this.paperStatusFilter = "";
          this.paperTagFilter = "";
          this.render();
        };
        frag.appendChild(rowEl);
      }
      container.appendChild(frag);
      return;
    }

    const shown = matchingEntries.slice(0, this.searchRenderLimit);
    this.$("search-results-meta").textContent = `${matchingEntries.length} 条要点（已显示 ${shown.length}）`;
    if (!shown.length) {
      moreWrap.hidden = true;
      container.appendChild(this.text("div", "没有匹配的要点。", "paper-empty-rows"));
      return;
    }

    const frag = document.createDocumentFragment();
    for (const { doc, row } of shown) {
      frag.appendChild(this.buildInsightEntry(doc, row, { showPaperLink: true, terms }));
    }
    container.appendChild(frag);

    moreWrap.hidden = matchingEntries.length <= this.searchRenderLimit;
    if (!moreWrap.hidden) {
      this.$("search-show-more").textContent = `显示更多（剩余 ${matchingEntries.length - this.searchRenderLimit} 条）`;
    }
  },

  /* ==================== Edit Modal ==================== */
  openEditRow(doc, row) {
    this.editingRef = { docID: doc.id, rowID: row.id };
    this.$("edit-row-paper").textContent = this.displayTitle(doc);
    this.$("edit-question").value = row.question || "";
    this.$("edit-category").value = row.category || "";
    this.$("edit-answer").value = row.answer || "";
    this.$("edit-method").value = row.method || "";
    this.$("edit-object").value = row.object || "";
    this.$("edit-note").value = row.note || "";
    this.editStatus = row.status || "未读";
    this.updateEditStatusUI();
    this.$("edit-row-dialog").showModal();
  },
  updateEditStatusUI() {
    for (const btn of document.querySelectorAll("#edit-status-group [data-edit-status]")) {
      const on = btn.dataset.editStatus === this.editStatus;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", String(on));
    }
  },
  async saveEditRow() {
    if (!this.editingRef) return;
    const { docID, rowID } = this.editingRef;
    await this.controller.updateRow(docID, rowID, {
      question: this.$("edit-question").value,
      category: this.$("edit-category").value,
      answer: this.$("edit-answer").value,
      method: this.$("edit-method").value,
      object: this.$("edit-object").value,
      note: this.$("edit-note").value,
      status: this.editStatus
    });
    this.$("edit-row-dialog").close();
    this.editingRef = null;
    this.notice("修改已保存。", "success");
  },

  /* ==================== Export Helpers ==================== */
  async doExportCurrentPaper(format) {
    const doc = this.docID ? this.controller.state.documents[this.docID] : null;
    if (!doc || !doc.rows.length) { this.notice("当前论文没有可导出的要点。", "error"); return; }
    const entries = doc.rows.map(row => ({ doc, row }));
    if (await this.controller.exportRows(window, entries, format)) {
      this.notice(`已导出 ${entries.length} 条要点为 ${format.toUpperCase()}。`, "success");
    }
  },
  async doExportGlobal(format) {
    if (!this.lastExportEntries.length) { this.notice("当前没有可导出的要点。", "error"); return; }
    if (await this.controller.exportRows(window, this.lastExportEntries, format)) {
      this.notice(`已导出 ${this.lastExportEntries.length} 条要点为 ${format.toUpperCase()}。`, "success");
    }
  },

  /* ==================== Built-in Zotero Library Picker ==================== */
  async openImportPicker() {
    this.importState.selectedIDs.clear();
    this.importState.renderLimit = 200;
    this.$("import-search").value = "";
    this.updateImportToggleUI();
    this.$("import-dialog").showModal();
    await this.refreshImportPicker();
  },
  async refreshImportPicker() {
    const st = this.importState;
    st.loading = true;
    this.$("import-match-count").textContent = "正在读取 Zotero 文库目录…";
    this.$("import-list").replaceChildren(this.text("div", "正在加载 Zotero 文献列表…", "import-empty"));
    st.libraries = await this.controller.listZoteroTree();
    if (!st.libraries.length) {
      st.loading = false;
      this.$("import-tree").replaceChildren();
      this.$("import-match-count").textContent = "未找到可用的 Zotero 文库";
      this.$("import-list").replaceChildren(this.text("div", "当前 Zotero 中没有可用的文献库。", "import-empty"));
      return;
    }
    const stillValidLib = st.libraries.some(l => l.libraryID === st.activeLibraryID);
    if (!stillValidLib) {
      st.activeLibraryID = st.libraries[0].libraryID;
      st.activeCollectionID = null;
      st.activeUnfiled = false;
    }
    this.renderImportTree();
    await this.loadImportItems();
  },
  renderImportTree() {
    const st = this.importState;
    const container = this.$("import-tree");
    container.replaceChildren();
    for (const lib of st.libraries) {
      container.appendChild(this.text("div", lib.name, "tree-lib-header"));
      const makeNode = (label, icon, isActive, depth, onClick) => {
        const btn = this.text("button", "", "tree-node" + (isActive ? " active" : ""));
        btn.type = "button";
        if (depth > 0) btn.style.paddingLeft = `${8 + depth * 12}px`;
        btn.append(this.text("span", icon, "tree-icon"), this.text("span", label, "tree-label"));
        btn.title = label;
        btn.onclick = () => this.action(onClick);
        return btn;
      };
      const isAll = st.activeLibraryID === lib.libraryID && !st.activeCollectionID && !st.activeUnfiled;
      container.appendChild(makeNode("全部文献", "▤", isAll, 0, async () => {
        st.activeLibraryID = lib.libraryID; st.activeCollectionID = null; st.activeUnfiled = false; st.renderLimit = 200;
        this.renderImportTree(); this.updateImportToggleUI(); await this.loadImportItems();
      }));
      const isUnfiled = st.activeLibraryID === lib.libraryID && st.activeUnfiled;
      container.appendChild(makeNode("未分类条目", "○", isUnfiled, 0, async () => {
        st.activeLibraryID = lib.libraryID; st.activeCollectionID = null; st.activeUnfiled = true; st.renderLimit = 200;
        this.renderImportTree(); this.updateImportToggleUI(); await this.loadImportItems();
      }));
      for (const col of lib.collections) {
        const isCol = st.activeLibraryID === lib.libraryID && st.activeCollectionID === col.id;
        container.appendChild(makeNode(col.name, "▸", isCol, col.depth + 1, async () => {
          st.activeLibraryID = lib.libraryID; st.activeCollectionID = col.id; st.activeUnfiled = false; st.renderLimit = 200;
          this.renderImportTree(); this.updateImportToggleUI(); await this.loadImportItems();
        }));
      }
    }
  },
  async loadImportItems() {
    const st = this.importState;
    st.loading = true;
    this.$("import-match-count").textContent = "正在读取文献…";
    st.items = await this.controller.listZoteroItems({
      libraryID: st.activeLibraryID,
      collectionID: st.activeCollectionID,
      unfiled: st.activeUnfiled,
      includeSubcollections: st.includeSubcollections
    });
    st.loading = false;
    this.updateImportToggleUI();
    this.renderImportList();
  },
  updateImportToggleUI() {
    const st = this.importState;
    const setToggle = (id, active) => {
      const el = this.$(id);
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", String(active));
    };
    setToggle("import-only-pdf", st.onlyPDF);
    setToggle("import-hide-imported", st.hideImported);
    setToggle("import-include-sub", st.includeSubcollections);
    this.$("import-include-sub").hidden = !st.activeCollectionID;
  },
  renderImportList() {
    const st = this.importState;
    const terms = String(this.$("import-search").value || "").trim().toLowerCase().split(/\s+/u).filter(Boolean);
    st.filtered = st.items.filter(item => {
      if (st.onlyPDF && item.pdfCount === 0) return false;
      if (st.hideImported && item.imported) return false;
      if (terms.length) {
        const hay = [item.titleZh || "", item.title, item.authors, item.year, item.publication, ...item.tags].join("\n").toLowerCase();
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });

    const listEl = this.$("import-list");
    listEl.replaceChildren();
    const shown = st.filtered.slice(0, st.renderLimit);

    if (!shown.length) {
      listEl.appendChild(this.text("div", st.items.length ? "没有匹配的文献。" : "当前分类下暂无文献。", "import-empty"));
    } else {
      const frag = document.createDocumentFragment();
      for (const item of shown) {
        const hasPDF = item.pdfCount > 0;
        const selected = st.selectedIDs.has(item.itemID);
        const row = this.text("div", "", "import-row" + (selected ? " selected" : "") + (!hasPDF ? " no-pdf" : ""));
        row.tabIndex = hasPDF ? 0 : -1;
        const check = this.text("span", selected ? "✓" : "", "import-check");
        const main = this.text("div", "", "import-row-main");
        main.appendChild(this.text("div", item.titleZh || item.title, "import-row-title"));
        main.appendChild(this.text("div", [item.authors || "作者未记录", item.year, item.publication].filter(Boolean).join(" · "), "import-row-meta"));
        const badges = this.text("div", "", "import-row-badges");
        badges.appendChild(this.text("span", hasPDF ? (item.pdfCount > 1 ? `${item.pdfCount} PDF` : "PDF") : "无 PDF", "pdf-text" + (hasPDF ? "" : " missing")));
        if (item.imported) {
          badges.appendChild(this.text("span", `已导入`, "imported-text"));
          const jumpBtn = this.text("button", "查看", "text-button");
          jumpBtn.type = "button";
          jumpBtn.onclick = ev => {
            ev.stopPropagation();
            this.docID = item.docID;
            this.view = "reader";
            this.$("import-dialog").close();
            this.render();
          };
          badges.appendChild(jumpBtn);
        }
        row.append(check, main, badges);
        const toggleSelect = () => {
          if (!hasPDF) return;
          if (st.selectedIDs.has(item.itemID)) st.selectedIDs.delete(item.itemID);
          else st.selectedIDs.add(item.itemID);
          this.renderImportList();
        };
        row.onclick = toggleSelect;
        row.onkeydown = ev => { if (["Enter", " "].includes(ev.key)) { ev.preventDefault(); toggleSelect(); } };
        frag.appendChild(row);
      }
      listEl.appendChild(frag);
    }

    const totalFiltered = st.filtered.length;
    this.$("import-match-count").textContent = `${totalFiltered} 篇匹配（共 ${st.items.length} 篇）`;
    const moreWrap = this.$("import-more-wrap");
    moreWrap.hidden = totalFiltered <= st.renderLimit;
    if (!moreWrap.hidden) this.$("import-show-more").textContent = `显示更多（剩余 ${totalFiltered - st.renderLimit} 篇）`;

    const selectedCount = st.selectedIDs.size;
    this.$("import-selected-count").textContent = `已选择 ${selectedCount} 篇`;
    const busyConn = Boolean(this.controller.connectionJob);
    this.$("import-only-btn").disabled = selectedCount === 0;
    this.$("import-and-analyze-btn").disabled = selectedCount === 0 || busyConn;
    this.$("import-only-btn").textContent = selectedCount ? `仅导入 (${selectedCount})` : "仅导入";
    this.$("import-and-analyze-btn").textContent = selectedCount ? `导入并分析 (${selectedCount})` : "导入并分析";
  },
  async confirmImport(autoAnalyze = false) {
    const ids = [...this.importState.selectedIDs];
    if (!ids.length) return;
    this.$("import-only-btn").disabled = true;
    this.$("import-and-analyze-btn").disabled = true;
    try {
      const { documents, primary, skipped, skippedTitles } = await this.controller.importZoteroItems(ids);
      this.$("import-dialog").close();
      this.docID = primary.id;
      this.view = "reader";
      this.paperStatusFilter = "";
      this.paperTagFilter = "";
      this.render();
      const skipNote = skipped ? `（跳过 ${skipped} 篇未下载本地 PDF：${skippedTitles.slice(0, 2).join("、")}）` : "";
      if (!autoAnalyze) {
        this.notice(`已导入 ${documents.length} 篇论文${skipNote}。`, "success");
        return;
      }
      const wasBusy = Boolean(this.controller.job);
      this.notice(`已导入 ${documents.length} 篇论文${skipNote}，已加入分析队列…`);
      const summary = await this.controller.enqueueAnalysis(documents.map(d => d.id));
      if (!wasBusy) this.reportQueueSummary(summary);
    } finally {
      this.renderImportList();
    }
  },
  async selectCurrent(options = {}) {
    const { documents, primary, skipped } = await this.controller.getSelectedDocuments(options);
    this.docID = primary.id;
    this.view = "reader";
    this.paperStatusFilter = "";
    this.paperTagFilter = "";
    this.render();
    const skipNote = skipped ? `（跳过 ${skipped} 篇无本地 PDF）` : "";
    const autoOn = this.controller.state.settings.autoAnalyzeOnImport !== false;
    const unanalyzed = documents.filter(d => !d.rows.length).map(d => d.id);
    if (autoOn && unanalyzed.length && !this.controller.connectionJob) {
      const wasBusy = Boolean(this.controller.job);
      this.notice(`已导入 ${documents.length} 篇论文${skipNote}，正在自动分析…`);
      const summary = await this.controller.enqueueAnalysis(unanalyzed);
      if (!wasBusy) this.reportQueueSummary(summary);
    } else {
      this.notice(`已导入 ${documents.length} 篇论文${skipNote}。`, "success");
    }
  },

  /* ==================== Click-to-Switch Model Picker ==================== */
  async openModelPicker({ forSettings = false, agent = null } = {}) {
    const settings = this.controller.agents.migrate(this.controller.state.settings);
    this.pickerState.forSettings = Boolean(forSettings);
    this.pickerState.agent = agent || settings.agent || "dsh";
    this.$("picker-search").value = "";
    this.$("picker-custom-input").value = "";
    this.$("picker-open-settings").hidden = Boolean(forSettings);
    this.$("model-picker-dialog").showModal();
    await this.loadModelPickerList();
    this.$("picker-search").focus();
  },
  async loadModelPickerList() {
    const agent = this.pickerState.agent;
    for (const btn of document.querySelectorAll("#picker-agent-group [data-picker-agent]")) {
      const on = btn.dataset.pickerAgent === agent;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    }
    this.$("picker-fetch-api").hidden = agent !== "api";
    this.$("picker-custom-input").placeholder = agent === "dsh"
      ? "自定义输入 provider/model（如 workbuddy/glm-5.4）"
      : agent === "api"
        ? "自定义输入模型 ID（如 deepseek-chat）"
        : "自定义输入模型名（留空用默认）";
    this.pickerState.loading = true;
    this.$("picker-list").replaceChildren(this.text("div", "正在读取可用模型列表…", "import-empty"));
    this.pickerState.items = await this.controller.listAvailableModels(agent);
    this.pickerState.loading = false;
    this.renderModelPickerList();
  },
  async fetchRemoteApiModelsIntoPicker() {
    const btn = this.$("picker-fetch-api");
    btn.disabled = true;
    btn.textContent = "拉取中…";
    try {
      const baseUrl = this.pickerState.forSettings ? this.$("setting-api-base").value : undefined;
      const apiKey = this.pickerState.forSettings ? this.$("setting-api-key").value : undefined;
      const remote = await this.controller.fetchApiModels(baseUrl, apiKey);
      if (!remote.length) {
        this.notice("该接口未返回可用聊天模型，请手动输入模型 ID。", "error");
        return;
      }
      const seen = new Set(remote.map(x => x.id));
      const merged = [...remote, ...this.pickerState.items.filter(x => !seen.has(x.id))];
      this.pickerState.items = merged;
      this.renderModelPickerList();
      this.notice(`已从远端接口获取 ${remote.length} 个模型。`, "success");
    } finally {
      btn.disabled = false;
      btn.textContent = "拉取接口模型";
    }
  },
  renderModelPickerList() {
    const agent = this.pickerState.agent;
    const settings = this.pickerState.forSettings && this.settingsDraft
      ? this.settingsDraft
      : this.controller.agents.migrate(this.controller.state.settings);
    const activeAgent = this.pickerState.forSettings ? this.draftAgent : settings.agent;
    const currentModel = String(settings.models?.[agent] || "").trim();
    const terms = String(this.$("picker-search").value || "").trim().toLowerCase().split(/\s+/u).filter(Boolean);

    const filtered = (this.pickerState.items || []).filter(it => {
      if (!terms.length) return true;
      const hay = `${it.label} ${it.id} ${it.detail || ""} ${it.group || ""}`.toLowerCase();
      return terms.every(t => hay.includes(t));
    });
    this.$("picker-count").textContent = `${filtered.length} 个可选模型`;

    const list = this.$("picker-list");
    list.replaceChildren();
    if (!filtered.length) {
      list.appendChild(this.text("div", "没有匹配的模型，可在下方直接输入自定义模型名。", "import-empty"));
      return;
    }

    const frag = document.createDocumentFragment();
    let lastGroup = null;
    for (const item of filtered) {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        frag.appendChild(this.text("div", item.group, "picker-group-label"));
      }
      const isSelected = activeAgent === agent && currentModel === item.id;
      const row = this.text("button", "", "picker-item" + (isSelected ? " active" : ""));
      row.type = "button";
      const main = this.text("div", "", "picker-item-main");
      main.appendChild(this.text("div", item.label, "picker-item-label"));
      if (item.detail && item.detail !== item.label) {
        main.appendChild(this.text("div", item.detail, "picker-item-detail"));
      }
      row.append(main, this.text("span", isSelected ? "✓" : "", "picker-check"));
      row.onclick = () => this.action(() => this.selectPickedModel(item));
      frag.appendChild(row);
    }
    list.appendChild(frag);
  },
  async selectPickedModel(item) {
    const agent = this.pickerState.agent;
    if (this.pickerState.forSettings) {
      this.showAgentDraft(agent);
      this.$("setting-model").value = item.id;
      if (agent === "api" && item.apiBaseUrl) {
        this.$("setting-api-base").value = item.apiBaseUrl;
      }
      this.rememberAgentDraft();
      this.$("model-picker-dialog").close();
      return;
    }
    await this.controller.setEngineAndModel({
      agent,
      model: item.id,
      apiBaseUrl: item.apiBaseUrl
    });
    this.$("model-picker-dialog").close();
    const desc = item.id ? `${item.label}（${item.id}）` : item.label;
    this.notice(`已切换模型：${desc}`, "success");
  },
  async applyCustomPickedModel() {
    const val = String(this.$("picker-custom-input").value || "").trim();
    const agent = this.pickerState.agent;
    await this.selectPickedModel({ id: val, label: val || "默认模型" });
  },

  /* ==================== Settings Dialog ==================== */
  openSettings() {
    const settings = this.controller.agents.migrate(this.controller.state.settings);
    this.settingsDraft = JSON.parse(JSON.stringify(settings));
    this.showAgentDraft(settings.agent);
    this.$("setting-api-base").value = settings.apiBaseUrl || "https://api.deepseek.com/v1";
    this.$("setting-api-key").value = settings.apiKey || "";
    this.$("setting-profile").value = settings.dshProfile;
    this.$("setting-skim-chars").value = settings.skimMaxChars || 48000;
    this.$("setting-chars").value = settings.chunkChars;
    this.$("setting-focus").value = settings.focus;
    const skipOn = settings.skipReferences !== false;
    this.settingsDraft.skipReferences = skipOn;
    const skipBtn = this.$("setting-skip-refs");
    skipBtn.classList.toggle("active", skipOn);
    skipBtn.setAttribute("aria-pressed", String(skipOn));
    const autoOn = settings.autoAnalyzeOnImport !== false;
    this.settingsDraft.autoAnalyzeOnImport = autoOn;
    const autoBtn = this.$("setting-auto-analyze");
    autoBtn.classList.toggle("active", autoOn);
    autoBtn.setAttribute("aria-pressed", String(autoOn));
    const box = this.$("connection-status");
    box.hidden = true;
    box.textContent = "";
    this.$("settings-dialog").showModal();
    this.controller.readDshDesktopModel?.().then(liveModel => {
      const hint = this.$("dsh-desktop-model-hint");
      if (hint) {
        hint.textContent = liveModel
          ? `模型留空时实时跟随 DSH 桌面端（当前检测到：${liveModel}）。`
          : "模型留空时自动实时跟随 DSH 桌面端当前所选模型。";
      }
      if (this.draftAgent === "dsh") {
        this.$("setting-model").placeholder = liveModel
          ? `留空自动跟随 DSH 桌面端（当前：${liveModel}）`
          : "留空自动跟随 DSH 桌面端当前所选模型";
      }
    }).catch(() => {});
  },
  async saveSettings(closeDialog = true) {
    this.rememberAgentDraft();
    await this.controller.saveSettings({
      ...this.settingsDraft,
      agent: this.draftAgent,
      apiBaseUrl: this.$("setting-api-base").value,
      apiKey: this.$("setting-api-key").value,
      dshProfile: this.$("setting-profile").value,
      skimMaxChars: this.$("setting-skim-chars").value,
      chunkChars: this.$("setting-chars").value,
      skipReferences: this.settingsDraft.skipReferences !== false,
      autoAnalyzeOnImport: this.settingsDraft.autoAnalyzeOnImport !== false,
      focus: this.$("setting-focus").value
    });
    if (closeDialog) {
      this.$("settings-dialog").close();
      this.notice(`设置已保存，当前引擎：${this.controller.agentName()}。`, "success");
    }
  },
  rememberAgentDraft() {
    if (!this.settingsDraft || !this.draftAgent) return;
    if (this.draftAgent === "api") {
      this.settingsDraft.apiBaseUrl = this.$("setting-api-base").value;
      this.settingsDraft.apiKey = this.$("setting-api-key").value;
    } else {
      this.settingsDraft.paths[this.draftAgent] = this.$("setting-path").value;
    }
    this.settingsDraft.models[this.draftAgent] = this.$("setting-model").value;
  },
  showAgentDraft(agent) {
    this.draftAgent = agent;
    for (const btn of document.querySelectorAll("#setting-agent-group [data-setting-agent]")) {
      const active = btn.dataset.settingAgent === agent;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    }
    const isApi = agent === "api";
    this.$("api-config-fields").hidden = !isApi;
    this.$("cli-path-field").hidden = isApi;
    if (isApi) {
      this.$("setting-api-base").value = this.settingsDraft.apiBaseUrl || "https://api.deepseek.com/v1";
      this.$("setting-api-key").value = this.settingsDraft.apiKey || "";
    } else {
      this.$("setting-path").value = this.settingsDraft.paths[agent] || "";
    }
    this.$("setting-model").value = this.settingsDraft.models[agent] || "";
    this.$("setting-model").placeholder = agent === "api"
      ? "例如 deepseek-chat、gpt-4o-mini、qwen2.5:14b"
      : agent === "dsh"
        ? (this.controller._lastDesktopDshModel ? `留空自动跟随 DSH 桌面端（当前：${this.controller._lastDesktopDshModel}）` : "留空自动跟随 DSH 桌面端当前所选模型")
        : "留空沿用当前引擎默认模型";
    this.$("dsh-profile-field").hidden = agent !== "dsh";
    this.$("agent-help").textContent = {
      api: "无需安装命令行工具：填入任意 OpenAI 兼容接口（DeepSeek / 硅基流动 / OpenRouter / OpenAI / 本地 Ollama）即可开箱即用。",
      codex: "需要已登录的 Codex CLI（自动支持 ChatGPT.app / Codex.app 内置 CLI）。",
      antigravity: "需要官方 agy CLI；若自动查找不到，请手动选择 agy 可执行文件。",
      dsh: "自动识别 DeepSeek Harness.app 内置 dsh CLI；模型留空时实时跟随你在 DSH 桌面端选择的模型。"
    }[agent];
  }
};
window.addEventListener("DOMContentLoaded", () => PQUI.action(() => PQUI.init()), { once: true });
