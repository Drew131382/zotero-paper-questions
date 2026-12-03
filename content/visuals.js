(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PQVisuals = api;
})(this, function () {
  "use strict";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const TYPE_LABELS = {
    flow: "流程脉络",
    bars: "量化对比",
    matrix: "对比矩阵",
    hierarchy: "框架拆解"
  };

  function el(doc, tag, className = "", text = "") {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== "") node.textContent = String(text);
    return node;
  }

  function svgEl(doc, tag, attrs = {}) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  function makeDownArrowSVG(doc) {
    const svg = svgEl(doc, "svg", { class: "v-flow-arrow", viewBox: "0 0 16 18", width: "16", height: "18", "aria-hidden": "true" });
    svg.appendChild(svgEl(doc, "line", { x1: "8", y1: "0", x2: "8", y2: "13", stroke: "currentColor", "stroke-width": "1.3" }));
    svg.appendChild(svgEl(doc, "polyline", { points: "4.5,10 8,14.5 11.5,10", fill: "none", stroke: "currentColor", "stroke-width": "1.3", "stroke-linecap": "round", "stroke-linejoin": "round" }));
    return svg;
  }

  function renderFlow(doc, v) {
    const wrap = el(doc, "div", "v-flow");
    const steps = Array.isArray(v.steps) ? v.steps : [];
    steps.forEach((step, idx) => {
      const row = el(doc, "div", "v-flow-step");
      const badge = el(doc, "span", "v-flow-num", String(idx + 1).padStart(2, "0"));
      const content = el(doc, "div", "v-flow-content");
      content.appendChild(el(doc, "div", "v-flow-label", step.label));
      if (step.detail) content.appendChild(el(doc, "div", "v-flow-detail", step.detail));
      row.append(badge, content);
      wrap.appendChild(row);
      if (idx < steps.length - 1) {
        const conn = el(doc, "div", "v-flow-conn");
        conn.appendChild(makeDownArrowSVG(doc));
        wrap.appendChild(conn);
      }
    });
    return wrap;
  }

  function formatNumber(n) {
    if (!Number.isFinite(n)) return "";
    if (Number.isInteger(n)) return String(n);
    const fixed = Math.abs(n) >= 100 ? n.toFixed(1) : n.toFixed(2);
    return fixed.replace(/\.?0+$/u, "");
  }

  function renderBars(doc, v) {
    const wrap = el(doc, "div", "v-bars");
    const items = Array.isArray(v.items) ? v.items : [];
    const maxAbs = Math.max(...items.map(it => Math.abs(it.value)), 0.0001);
    const unit = v.unit ? (v.unit === "%" ? "%" : ` ${v.unit}`) : "";

    for (const it of items) {
      const pct = Math.max(2, Math.min(100, (Math.abs(it.value) / maxAbs) * 100));
      const row = el(doc, "div", "v-bar-row" + (it.highlight ? " is-highlight" : ""));

      const head = el(doc, "div", "v-bar-head");
      const left = el(doc, "div", "v-bar-label-wrap");
      left.appendChild(el(doc, "span", "v-bar-label", it.label));
      if (it.note) left.appendChild(el(doc, "span", "v-bar-note", it.note));
      const valText = `${formatNumber(it.value)}${unit}`;
      head.append(left, el(doc, "span", "v-bar-val", valText));

      const track = el(doc, "div", "v-bar-track");
      const svg = svgEl(doc, "svg", { class: "v-bar-svg", viewBox: "0 0 100 6", preserveAspectRatio: "none", width: "100%", height: "6", "aria-hidden": "true" });
      svg.appendChild(svgEl(doc, "rect", { x: "0", y: "0", width: "100", height: "6", rx: "2", class: "v-bar-bg" }));
      svg.appendChild(svgEl(doc, "rect", { x: "0", y: "0", width: pct.toFixed(2), height: "6", rx: "2", class: it.highlight ? "v-bar-fill-hi" : "v-bar-fill" }));
      track.appendChild(svg);

      row.append(head, track);
      wrap.appendChild(row);
    }
    return wrap;
  }

  function renderMatrix(doc, v) {
    const wrap = el(doc, "div", "v-matrix-wrap");
    const table = el(doc, "table", "v-matrix");
    const thead = doc.createElement("thead");
    const trHead = doc.createElement("tr");
    for (const col of (v.columns || [])) {
      trHead.appendChild(el(doc, "th", "", col));
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = doc.createElement("tbody");
    for (const r of (v.rows || [])) {
      const tr = doc.createElement("tr");
      r.forEach((cell, idx) => {
        tr.appendChild(el(doc, "td", idx === 0 ? "v-matrix-lead" : "", cell));
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function makeBranchTickSVG(doc) {
    const svg = svgEl(doc, "svg", { class: "v-tree-tick", viewBox: "0 0 14 14", width: "14", height: "14", "aria-hidden": "true" });
    svg.appendChild(svgEl(doc, "path", { d: "M1 0 V7 H13", fill: "none", stroke: "currentColor", "stroke-width": "1.2" }));
    return svg;
  }

  function renderHierarchy(doc, v) {
    const wrap = el(doc, "div", "v-tree");
    wrap.appendChild(el(doc, "div", "v-tree-root", v.root));
    const list = el(doc, "div", "v-tree-branches");
    for (const br of (v.branches || [])) {
      const bWrap = el(doc, "div", "v-tree-branch");
      const bHead = el(doc, "div", "v-tree-branch-head");
      bHead.append(makeBranchTickSVG(doc), el(doc, "span", "v-tree-branch-label", br.label));
      bWrap.appendChild(bHead);
      if (Array.isArray(br.items) && br.items.length) {
        const ul = el(doc, "ul", "v-tree-items");
        for (const it of br.items) ul.appendChild(el(doc, "li", "", it));
        bWrap.appendChild(ul);
      }
      list.appendChild(bWrap);
    }
    wrap.appendChild(list);
    return wrap;
  }

  function renderFigure(v, { doc = typeof document !== "undefined" ? document : null, onJumpPage = null } = {}) {
    if (!doc || !v || !v.type) return null;
    let body = null;
    if (v.type === "flow") body = renderFlow(doc, v);
    else if (v.type === "bars") body = renderBars(doc, v);
    else if (v.type === "matrix") body = renderMatrix(doc, v);
    else if (v.type === "hierarchy") body = renderHierarchy(doc, v);
    if (!body) return null;

    const fig = el(doc, "figure", "visual-figure");
    const head = el(doc, "div", "visual-head");
    const titleGroup = el(doc, "div", "visual-title-group");
    titleGroup.append(
      el(doc, "span", "visual-type", TYPE_LABELS[v.type] || "图解"),
      el(doc, "span", "visual-title", v.title || "")
    );
    head.appendChild(titleGroup);

    if (Number.isInteger(v.page) && v.page > 0 && typeof onJumpPage === "function") {
      const btn = el(doc, "button", "page-link", `PDF 第 ${v.page} 页 ↗`);
      btn.type = "button";
      btn.onclick = () => onJumpPage(v.page);
      head.appendChild(btn);
    }

    fig.append(head, body);
    if (v.caption) fig.appendChild(el(doc, "figcaption", "visual-caption", v.caption));
    return fig;
  }

  return { renderFigure };
});
