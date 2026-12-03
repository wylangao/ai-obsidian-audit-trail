// The step graph: a tab showing each original note (green dot) linked to its
// history (red dots). It moves like Obsidian's graph (core/physics.js, a
// d3-force model): one connected graph that settles, then breathes. Drag dots,
// scroll to zoom, drag the background to pan.
//   - hover a green dot: a popup lists all its red items
//   - hover a red dot: a panel slides in from the right with the original
//     note's content
//   - click any dot to open that note

const { ItemView, MarkdownRenderer, TFile } = require("obsidian");
const { buildCluster, layoutClusters, graphSize, greenHoverLines, legendItems, changeTimeline, timelineState, timelineMove, timelineCaption } = require("../core/graph");
const { createSimulation, frame, setDragging, breathOf, reheat } = require("../core/physics");
const { NavBar } = require("./NavBar");
const { ICON_ID } = require("./icon");

const VIEW_TYPE = "csl-step-graph";
const SVG_NS = "http://www.w3.org/2000/svg";
const PREVIEW_CHARS = 20000; // how much of the original note the panel shows (long notes end with "…")
const REDRAW_MS = 500;
const DRAG_PX = 4; // a press that moves less than this is a click
const HIDDEN_CHECK_MS = 500; // while the tab is hidden, check this often instead of animating
const HOVER_MS = 300; // a dot gliding under a still mouse isn't a hover
const BREATH_PULSE = 0.08; // dots swell by ±8% as their cluster breathes
const LABEL_FADE_FROM = 0.35; // zoom level where labels are fully faded out
const LABEL_FADE_RANGE = 0.3; // ...and fully visible this much zoom later

class StepGraphView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.notePath = null; // null = every note that has history
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return this.notePath ? `Step graph: ${this.notePath.replace(/\.md$/i, "").split("/").pop()}` : "Step graph";
  }

  getIcon() {
    return ICON_ID;
  }

  getState() {
    return { notePath: this.notePath };
  }

  async setState(state, result) {
    this.notePath = (state && state.notePath) || null;
    await super.setState(state, result);
    this.draw();
  }

  async onOpen() {
    const redrawSoon = () => {
      window.clearTimeout(this.redrawTimer);
      this.redrawTimer = window.setTimeout(() => this.draw(), REDRAW_MS);
    };
    const isLog = (f) => f && this.plugin.paths.isHistoryNote(f);
    this.registerEvent(this.app.vault.on("create", (f) => isLog(f) && redrawSoon()));
    this.registerEvent(this.app.vault.on("delete", (f) => isLog(f) && redrawSoon()));
    this.registerEvent(this.app.vault.on("rename", () => redrawSoon()));
    this.draw();
  }

  async onClose() {
    window.clearTimeout(this.redrawTimer);
    this.stopAnimation();
    NavBar.clear(this);
  }

  /** The clusters to draw: one note, or every note that has a Steps History. */
  clusters() {
    const plugin = this.plugin;
    const entries = Object.values(plugin.entries);
    const notePaths = this.notePath ? [this.notePath] : plugin.notesWithHistory();
    return notePaths.map((p) => {
      const history = plugin.history.fileFor(p);
      return buildCluster(p, history ? history.path : null, plugin.changeFilesFor(p), entries.filter((e) => plugin.paths.entryTouchesPath(e, p)));
    });
  }

  draw() {
    this.stopAnimation();
    const root = this.contentEl;
    root.empty();
    root.addClass("csl-graph-root");

    const local = Boolean(this.notePath);
    const clusters = layoutClusters(this.clusters());
    this.drawLegend(root, local);
    if (!clusters.length) {
      root.createDiv({ cls: "csl-graph-empty", text: "No Copilot history yet. Ask Copilot to edit a note, and it will show up here." });
      return;
    }

    const { w, h } = graphSize(clusters);
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "csl-graph-svg");
    root.appendChild(svg);
    this.svg = svg;
    this.camera = { x: 0, y: 0, w, h }; // the visible part of the graph (zoom/pan)
    this.tooltip = root.createDiv({ cls: "csl-graph-tooltip" });
    this.slicer = this.createSlicer(root);
    this.enablePanZoom(svg);
    svg.addEventListener("mousemove", () => (this.lastMouseMove = Date.now()));

    // One graph, no compartments: every dot is pulled toward the middle and
    // pushes every other dot. Red dots start bunched on their green dot and flow out.
    const center = { anchorX: w / 2, anchorY: h / 2 };
    const simNodes = [];
    const simLinks = [];
    const edgeLayer = el("g", { class: "csl-edges" }, svg);
    const dotLayer = el("g", { class: "csl-dots" }, svg);
    this.edges = [];
    clusters.forEach((c, i) => {
      const green = { id: `${i}:g`, group: i, color: "green", node: c.green, cluster: c, x: c.green.x, y: c.green.y, ...center, neighbors: [], lines: [] };
      simNodes.push(green);
      c.reds.forEach((r, k) => {
        const angle = (2 * Math.PI * k) / Math.max(c.reds.length, 1);
        const red = {
          id: `${i}:r${k}`,
          group: i,
          color: "red",
          node: r,
          cluster: c,
          x: c.green.x + 30 * Math.cos(angle),
          y: c.green.y + 30 * Math.sin(angle),
          ...center,
          neighbors: [green],
          lines: [],
        };
        simNodes.push(red);
        simLinks.push({ source: green.id, target: red.id });
        const line = el("line", { class: "csl-edge" }, edgeLayer);
        this.edges.push({ line, a: green, b: red });
        green.neighbors.push(red);
        green.lines.push(line);
        red.lines.push(line);
      });
    });
    this.sim = createSimulation(simNodes, simLinks);
    // Like Obsidian: a dot's size grows with its number of links.
    for (const n of simNodes) {
      n.radius = n.color === "green" ? 11 + 2.5 * Math.sqrt(this.sim.degree.get(n) || 0) : 8;
      n.el = this.drawDot(dotLayer, n);
    }
    this.nodeById = new Map(simNodes.map((n) => [n.id, n]));
    this.timeline = changeTimeline(clusters);
    if (this.timelinePos != null && this.timelinePos >= this.timeline.length) this.timelinePos = null;
    this.caption = root.createDiv({ cls: "csl-graph-caption" });
    this.applyView();
    this.applyTimeline();
    this.render();
    this.animate();
  }

  /**
   * The « ‹ › » timeline in the tab's header: step through the changes in
   * order. The current change gets a ring, later ones fade out as if they
   * haven't happened yet, and the caption says which change it is.
   */
  applyTimeline() {
    const items = this.timeline;
    if (!items.length) {
      NavBar.clear(this);
      this.caption.removeClass("is-visible");
      return;
    }
    const state = timelineState(items, this.timelinePos);
    items.forEach((it, k) => {
      const n = this.nodeById.get(`${it.cluster}:r${it.red}`);
      if (!n) return;
      n.el.toggleClass("is-future", k > state.index);
      n.el.toggleClass("is-current", k === state.index);
      for (const line of n.lines) line.toggleClass("is-future", k > state.index);
    });
    const caption = timelineCaption(items, this.timelinePos);
    this.caption.setText(caption);
    this.caption.addClass("is-visible");
    NavBar.render(this, state, {
      tooltip: caption,
      onMove: (m) => {
        this.timelinePos = timelineMove(items, this.timelinePos, m);
        this.applyTimeline();
        reheat(this.sim, 0.12); // a small ripple as the graph changes
        this.animate();
      },
    });
  }

  /** Move the SVG elements to where the physics put the dots; dots swell gently as their cluster breathes. */
  render() {
    for (const n of this.sim.nodes) {
      n.el.setAttribute("transform", `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
      const swell = 1 + BREATH_PULSE * breathOf(this.sim, n.group);
      n.circle.setAttribute("r", (n.radius * swell).toFixed(2));
    }
    for (const { line, a, b } of this.edges) {
      line.setAttribute("x1", a.x.toFixed(1));
      line.setAttribute("y1", a.y.toFixed(1));
      line.setAttribute("x2", b.x.toFixed(1));
      line.setAttribute("y2", b.y.toFixed(1));
    }
  }

  /**
   * Animate every frame: the physics until the dots settle (or while one is
   * dragged), then breathing. Pauses while the tab is hidden.
   */
  animate() {
    if (this.frame || this.hiddenTimer) return;
    const step = () => {
      this.frame = null;
      if (!this.isVisible()) {
        this.hiddenTimer = window.setTimeout(() => {
          this.hiddenTimer = null;
          this.animate();
        }, HIDDEN_CHECK_MS);
        return;
      }
      frame(this.sim);
      this.render();
      this.frame = window.requestAnimationFrame(step);
    };
    this.frame = window.requestAnimationFrame(step);
  }

  isVisible() {
    const el = this.containerEl || this.contentEl;
    return typeof el.isShown === "function" ? el.isShown() : el.offsetParent !== null;
  }

  stopAnimation() {
    if (this.frame) window.cancelAnimationFrame(this.frame);
    if (this.hiddenTimer) window.clearTimeout(this.hiddenTimer);
    this.frame = null;
    this.hiddenTimer = null;
  }

  /**
   * One dot. Drag it and the graph follows; a click without dragging opens the
   * note. Hovering lights up the dot, its neighbors and their links (like
   * Obsidian), and shows the history list (green) or the original note (red).
   */
  drawDot(parent, simNode) {
    const { node, color, cluster } = simNode;
    const g = el("g", { class: `csl-node csl-node-${color}` }, parent);
    simNode.circle = el("circle", { r: simNode.radius }, g);
    const label = el("text", { y: simNode.radius + 16, "text-anchor": "middle" }, g);
    label.textContent = node.label;

    g.addEventListener("pointerdown", (evt) => {
      evt.stopPropagation(); // not a background pan
      g.setPointerCapture(evt.pointerId);
      const start = { x: evt.clientX, y: evt.clientY };
      let moved = false;
      const onMove = (e) => {
        if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_PX) return;
        if (!moved) {
          moved = true;
          this.dragging = true;
          setDragging(this.sim, true); // like d3: alphaTarget(0.3) keeps the graph awake
          this.tooltip.removeClass("is-visible");
        }
        const p = this.toGraph(e);
        simNode.fx = p.x;
        simNode.fy = p.y;
        this.animate();
      };
      const onUp = () => {
        g.removeEventListener("pointermove", onMove);
        g.removeEventListener("pointerup", onUp);
        g.removeEventListener("pointercancel", onUp);
        simNode.fx = simNode.fy = null;
        if (moved) {
          this.dragging = false;
          setDragging(this.sim, false); // let it settle again
          this.animate();
        } else this.openNote(node.path);
      };
      g.addEventListener("pointermove", onMove);
      g.addEventListener("pointerup", onUp);
      g.addEventListener("pointercancel", onUp);
    });
    g.addEventListener("mouseenter", (evt) => {
      // Ignore dots flowing under a still mouse; only real hovers count.
      if (this.dragging || Date.now() - (this.lastMouseMove || 0) > HOVER_MS) return;
      this.highlight(simNode, true);
      if (color === "green") this.showTooltip(evt, greenHoverLines(cluster));
      else this.openSlicer(cluster.green.path);
    });
    g.addEventListener("mousemove", (evt) => color === "green" && !this.dragging && this.moveTooltip(evt));
    g.addEventListener("mouseleave", () => {
      this.highlight(simNode, false);
      this.tooltip.removeClass("is-visible");
    });
    return g;
  }

  /** Like Obsidian: light up a dot, its neighbors and their links; dim everything else. */
  highlight(simNode, on) {
    this.svg.toggleClass("is-hovering", on);
    simNode.el.toggleClass("is-hovered", on);
    for (const n of simNode.neighbors) n.el.toggleClass("is-linked", on);
    for (const line of simNode.lines) line.toggleClass("is-linked", on);
  }

  // ----- zoom and pan -----

  applyView() {
    const v = this.camera;
    this.svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
    // Like Obsidian: labels fade out as you zoom out, and back in as you zoom in.
    const scale = (this.svg.clientWidth || v.w) / v.w;
    const opacity = Math.min(1, Math.max(0, (scale - LABEL_FADE_FROM) / LABEL_FADE_RANGE));
    this.svg.style.setProperty("--csl-label-opacity", opacity.toFixed(2));
  }

  /** Screen position of a pointer event -> graph coordinates. */
  toGraph(evt) {
    const pt = this.svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    return pt.matrixTransform(this.svg.getScreenCTM().inverse());
  }

  /** Scroll to zoom around the pointer; drag the background to pan. */
  enablePanZoom(svg) {
    svg.addEventListener(
      "wheel",
      (evt) => {
        evt.preventDefault();
        const v = this.camera;
        const factor = Math.exp(evt.deltaY * 0.0015);
        const w = Math.min(Math.max(v.w * factor, 150), 20000);
        const k = w / v.w;
        const p = this.toGraph(evt);
        this.camera = { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k };
        this.applyView();
      },
      { passive: false }
    );
    svg.addEventListener("pointerdown", (evt) => {
      svg.setPointerCapture(evt.pointerId);
      svg.addClass("is-panning");
      const start = { x: evt.clientX, y: evt.clientY, view: { ...this.camera } };
      const scale = this.camera.w / svg.getBoundingClientRect().width;
      const onMove = (e) => {
        this.camera = { ...start.view, x: start.view.x - (e.clientX - start.x) * scale, y: start.view.y - (e.clientY - start.y) * scale };
        this.applyView();
      };
      const onUp = () => {
        svg.removeClass("is-panning");
        svg.removeEventListener("pointermove", onMove);
        svg.removeEventListener("pointerup", onUp);
        svg.removeEventListener("pointercancel", onUp);
      };
      svg.addEventListener("pointermove", onMove);
      svg.addEventListener("pointerup", onUp);
      svg.addEventListener("pointercancel", onUp);
    });
  }

  drawLegend(root, local) {
    const legend = root.createDiv({ cls: "csl-graph-legend" });
    for (const item of legendItems(local)) {
      const row = legend.createDiv({ cls: "csl-legend-row" });
      row.createSpan({ cls: `csl-dot csl-dot-${item.color}` });
      row.createSpan({ text: item.text });
    }
  }

  // ----- hover popup (green dots) -----

  showTooltip(evt, lines) {
    this.tooltip.empty();
    lines.forEach((line, i) => this.tooltip.createDiv({ cls: i === 0 ? "csl-tooltip-title" : "csl-tooltip-row", text: line }));
    this.tooltip.addClass("is-visible");
    this.moveTooltip(evt);
  }

  moveTooltip(evt) {
    const box = this.contentEl.getBoundingClientRect();
    this.tooltip.style.setProperty("--csl-x", `${evt.clientX - box.left + 14}px`);
    this.tooltip.style.setProperty("--csl-y", `${evt.clientY - box.top + 14}px`);
  }

  // ----- slide-in panel (red dots) -----

  createSlicer(root) {
    const slicer = root.createDiv({ cls: "csl-graph-slicer" });
    const header = slicer.createDiv({ cls: "csl-slicer-header" });
    this.slicerTitle = header.createDiv({ cls: "csl-slicer-title" });
    const open = header.createEl("button", { text: "Open" });
    open.addEventListener("click", () => this.slicerPath && this.openNote(this.slicerPath));
    const close = header.createEl("button", { text: "Close", cls: "csl-slicer-close" });
    close.addEventListener("click", () => slicer.removeClass("is-open"));
    this.slicerBody = slicer.createDiv({ cls: "csl-slicer-body markdown-rendered" });
    return slicer;
  }

  async openSlicer(notePath) {
    this.slicer.addClass("is-open");
    if (this.slicerPath === notePath) return;
    this.slicerPath = notePath;
    this.slicerTitle.setText(`Original note: ${notePath.replace(/\.md$/i, "").split("/").pop()}`);
    this.slicerBody.empty();
    const file = this.app.vault.getAbstractFileByPath(notePath);
    if (!(file instanceof TFile)) {
      this.slicerBody.setText("This note no longer exists.");
      return;
    }
    let text = await this.app.vault.cachedRead(file);
    if (text.length > PREVIEW_CHARS) text = text.slice(0, PREVIEW_CHARS) + "\n\n…";
    await MarkdownRenderer.render(this.app, text, this.slicerBody, notePath, this);
  }

  // Not named "open": View.open() is part of Obsidian's view lifecycle.
  openNote(path) {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) this.app.workspace.getLeaf("tab").openFile(f);
  }
}

/** Create an SVG element with attributes and append it to `parent`. */
function el(tag, attrs, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent.appendChild(node);
  return node;
}

module.exports = { StepGraphView, VIEW_TYPE };
