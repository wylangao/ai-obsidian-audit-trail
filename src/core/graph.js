// The step graph's model: which dots to draw, where, and what their hover
// shows. No Obsidian APIs (drawing lives in obsidian/StepGraphView.js).
//
//   green dot  = a note Copilot has changed
//   red dots   = its Steps History and each change log, linked to the green dot
//   gray dot   = a note AI hasn't changed yet (no change logs)

const { noExt, formatCentral, fileStamp } = require("./text");
const { changeTime } = require("./logs");
const { MOVES } = require("./versions");

/** Width x height of one cluster's area in the graph's coordinate space. */
const CELL = { w: 420, h: 340 };
/** Spacing between lone gray dots (notes AI hasn't changed). */
const GRAY_GAP = 110;

/** "2026/12/02 19:41:36" -> "2026-12-02 194136", the prefix of a receipt's file name. */
const stampOf = fileStamp;

/**
 * One cluster: an original note and its step logs.
 * @param notePath      the original note
 * @param historyPath   its Steps History, or null
 * @param changePaths   its change logs, oldest first
 * @param entries       logged Copilot runs, to show what was asked for each change
 */
function buildCluster(notePath, historyPath, changePaths, entries = []) {
  const label = noExt(notePath).split("/").pop();
  // Not changed by AI yet: a lone gray dot (an empty Steps History isn't evidence).
  if (!changePaths.length) return { green: { kind: "original", path: notePath, label, color: "gray" }, reds: [] };
  const byStamp = new Map(entries.map((e) => [stampOf(e.time), e]));
  const reds = [];
  if (historyPath) reds.push({ kind: "history", path: historyPath, label: "Steps History", detail: `${changePaths.length} change${changePaths.length === 1 ? "" : "s"}` });
  changePaths.forEach((p, i) => {
    const when = formatCentral(changeTime(p));
    const stamp = (p.split("/").pop().match(/^(\d{4}-\d{2}-\d{2} \d{6})/) || [])[1];
    const entry = stamp && byStamp.get(stamp);
    reds.push({
      kind: "change",
      path: p,
      label: `Change ${i + 1}`,
      entry: entry || null, // the run behind this receipt, for checking its fingerprints
      when,
      request: entry && entry.request ? entry.request : "",
      detail: when + (entry && entry.request ? ` · “${entry.request}”` : ""),
    });
  });
  return {
    green: { kind: "original", path: notePath, label, color: "green" },
    reds,
  };
}

/**
 * Positions: the green dot in the middle of its cell, red dots on a circle
 * around it (the circle grows with more dots so they never overlap).
 * Clusters are laid out in a grid, `columns` wide.
 */
function layoutClusters(clusters, columns = 3) {
  // Notes with history get a full cell each; lone gray dots (not changed by AI)
  // are packed closely in rows below them, so a big vault stays readable.
  const withHistory = clusters.filter((c) => c.reds.length).length;
  const cols = Math.max(1, Math.min(columns, withHistory || clusters.length));
  const width = Math.max(cols, 3) * CELL.w; // gray rows are at least three cells wide
  const grayCols = Math.max(1, Math.floor(width / GRAY_GAP));
  const top = Math.ceil(withHistory / cols) * CELL.h;
  let big = 0;
  let small = 0;
  return clusters.map((c) => {
    let cx;
    let cy;
    if (c.reds.length || !withHistory) {
      cx = (big % cols) * CELL.w + CELL.w / 2;
      cy = Math.floor(big / cols) * CELL.h + CELL.h / 2;
      big++;
    } else {
      cx = (small % grayCols) * GRAY_GAP + GRAY_GAP / 2;
      cy = top + Math.floor(small / grayCols) * GRAY_GAP + GRAY_GAP / 2;
      small++;
    }
    const n = c.reds.length;
    const radius = Math.max(110, (n * 34) / (2 * Math.PI));
    return {
      ...c,
      green: { ...c.green, x: cx, y: cy },
      reds: c.reds.map((r, k) => {
        const a = -Math.PI / 2 + (2 * Math.PI * k) / Math.max(n, 1);
        return { ...r, x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) };
      }),
    };
  });
}

/** The graph's coordinate space for a laid-out set of clusters. */
function graphSize(laidOut, columns = 3) {
  const withHistory = laidOut.filter((c) => c.reds.length).length;
  let w = Math.max(1, Math.min(columns, withHistory || laidOut.length)) * CELL.w;
  let h = Math.max(1, Math.ceil(withHistory / Math.max(1, Math.min(columns, withHistory || 1)))) * CELL.h;
  for (const c of laidOut) {
    w = Math.max(w, c.green.x + GRAY_GAP / 2);
    h = Math.max(h, c.green.y + GRAY_GAP / 2);
    for (const r of c.reds) { w = Math.max(w, r.x + 80); h = Math.max(h, r.y + 60); }
  }
  return { w, h };
}

/** Hover text for a green dot: every red item linked to it. */
function greenHoverLines(cluster) {
  if (cluster.green.color === "gray") return [`${cluster.green.label}: not changed by AI yet`];
  if (!cluster.reds.length) return [`${cluster.green.label}: no history yet`];
  return [`${cluster.green.label}: ${cluster.reds.length} history item${cluster.reds.length === 1 ? "" : "s"}`, ...cluster.reds.map((r) => `${r.label}: ${r.detail}`)];
}

/** Hover text for a red dot: which note it belongs to, what it is, and (for a receipt) its check. */
function redHoverLines(cluster, red, check = "") {
  const lines = [`${cluster.green.label}: ${red.label}`, red.detail];
  if (check) lines.push(check);
  return lines;
}

/**
 * The graph's « ‹ › » timeline: every change log in the graph, oldest first.
 * @returns [{ cluster, red, path, time, label, detail, note }] (cluster/red are indexes)
 */
function changeTimeline(clusters) {
  const items = [];
  clusters.forEach((c, ci) =>
    c.reds.forEach((r, ri) => {
      if (r.kind === "change") items.push({ cluster: ci, red: ri, path: r.path, time: changeTime(r.path), when: r.when, request: r.request, label: r.label, detail: r.detail, note: c.green.label });
    })
  );
  return items.sort((a, b) => a.time - b.time || (a.path < b.path ? -1 : 1));
}

/** Which change the timeline shows (null = the latest). */
function timelinePosition(items, pos) {
  if (!items.length) return null;
  return pos == null ? items.length - 1 : Math.min(Math.max(pos, 0), items.length - 1);
}

/** The bar's state for the timeline (same shape as barState, plus `text`). */
function timelineState(items, pos) {
  const p = timelinePosition(items, pos);
  if (p == null) return null;
  const n = items.length;
  return { index: p, total: n, edited: false, stamp: items[p].when, text: `Change ${p + 1} / ${n}`, version: { label: items[p].label }, atStart: p === 0, atEnd: p === n - 1 };
}

/** Move along the timeline: "first" | "prev" | "next" | "latest". Returns the new position. */
function timelineMove(items, pos, moveName) {
  const p = timelinePosition(items, pos);
  if (p == null) return null;
  const np = MOVES[moveName](p, items.length);
  return np < 0 || np >= items.length ? p : np;
}

/**
 * Clusters whose note AI hadn't changed yet at the timeline's current change:
 * their first change comes later. The graph draws them gray until you step past it.
 * @returns Set of cluster indexes
 */
function notYetChanged(items, pos) {
  const p = timelinePosition(items, pos);
  const out = new Set();
  if (p == null) return out;
  const first = new Map(); // cluster -> index of its first change
  items.forEach((it, k) => { if (!first.has(it.cluster)) first.set(it.cluster, k); });
  for (const [cluster, k] of first) if (k > p) out.add(cluster);
  return out;
}

/** Hover text for the timeline bar: the prompt behind the change being shown. */
function timelinePrompt(items, pos) {
  const p = timelinePosition(items, pos);
  if (p == null) return "";
  const it = items[p];
  return it.request ? `Prompt: “${it.request}”` : `${it.note} · ${it.label}: no prompt logged`;
}

/** The legend shown in the corner. */
function legendItems(local) {
  return [
    { color: "green", text: local ? "Green: note changed by AI (hover to list its history)" : "Green: notes changed by AI (hover to list their history)" },
    { color: "red", text: "Red: history (hover to see the original note)" },
    { color: "gray", text: "Gray: not changed by AI yet" },
    { color: "flagged", text: "Orange ring: receipt edited after it was made" },
  ];
}

/**
 * Which notes the graph shows: with a note open, every note in its folder
 * and the folders inside it (its branch); otherwise every note.
 * Notes changed by AI come first, so they survive the `max` cut.
 * @param allPaths   every normal note in the vault
 * @param changed    (path) => true if AI changed that note
 */
function notesInBranch(allPaths, notePath, changed = () => false, max = Infinity) {
  const dir = notePath ? notePath.split("/").slice(0, -1).join("/") : "";
  const inBranch = allPaths.filter((p) => !dir || p.startsWith(dir + "/"));
  if (notePath && !inBranch.includes(notePath)) inBranch.push(notePath);
  const sorted = inBranch.slice().sort((a, b) => Number(changed(b)) - Number(changed(a)) || (a < b ? -1 : a > b ? 1 : 0));
  // Keep the open note even when there are more notes than `max`.
  const kept = sorted.slice(0, max);
  if (notePath && !kept.includes(notePath)) kept[kept.length - 1] = notePath;
  return { paths: kept, total: sorted.length, folder: dir };
}


module.exports = { CELL, stampOf, buildCluster, layoutClusters, graphSize, greenHoverLines, redHoverLines, changeTimeline, timelineState, timelineMove, timelinePrompt, notYetChanged, legendItems, notesInBranch };
