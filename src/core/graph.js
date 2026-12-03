// The step graph's model: which dots to draw, where, and what their hover
// shows. No Obsidian APIs (drawing lives in obsidian/StepGraphView.js).
//
//   green dot  = an original note
//   red dots   = its Steps History and each change log, linked to the green dot

const { noExt, formatCentral } = require("./text");
const { changeTime } = require("./logs");
const { MOVES } = require("./versions");

/** Width x height of one cluster's area in the graph's coordinate space. */
const CELL = { w: 420, h: 340 };

/** "2026/12/02 19:41:36" -> "2026-12-02 194136", the prefix of a change log's file name. */
function stampOf(copilotTime) {
  return String(copilotTime).split("/").join("-").split(":").join("");
}

/**
 * One cluster: an original note and its step logs.
 * @param notePath      the original note
 * @param historyPath   its Steps History, or null
 * @param changePaths   its change logs, oldest first
 * @param entries       logged Copilot runs, to show what was asked for each change
 */
function buildCluster(notePath, historyPath, changePaths, entries = []) {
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
      detail: when + (entry && entry.request ? ` · “${entry.request}”` : ""),
    });
  });
  return {
    green: { kind: "original", path: notePath, label: noExt(notePath).split("/").pop() },
    reds,
  };
}

/**
 * Positions: the green dot in the middle of its cell, red dots on a circle
 * around it (the circle grows with more dots so they never overlap).
 * Clusters are laid out in a grid, `columns` wide.
 */
function layoutClusters(clusters, columns = 3) {
  const cols = Math.max(1, Math.min(columns, clusters.length));
  return clusters.map((c, i) => {
    const cx = (i % cols) * CELL.w + CELL.w / 2;
    const cy = Math.floor(i / cols) * CELL.h + CELL.h / 2;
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
  const cols = Math.max(1, Math.min(columns, laidOut.length));
  const rows = Math.max(1, Math.ceil(laidOut.length / cols));
  let w = cols * CELL.w;
  let h = rows * CELL.h;
  for (const c of laidOut) for (const r of c.reds) { w = Math.max(w, r.x + 80); h = Math.max(h, r.y + 60); }
  return { w, h };
}

/** Hover text for a green dot: every red item linked to it. */
function greenHoverLines(cluster) {
  if (!cluster.reds.length) return [`${cluster.green.label}: no history yet`];
  return [`${cluster.green.label}: ${cluster.reds.length} history item${cluster.reds.length === 1 ? "" : "s"}`, ...cluster.reds.map((r) => `${r.label}: ${r.detail}`)];
}

/**
 * The graph's « ‹ › » timeline: every change log in the graph, oldest first.
 * @returns [{ cluster, red, path, time, label, detail, note }] (cluster/red are indexes)
 */
function changeTimeline(clusters) {
  const items = [];
  clusters.forEach((c, ci) =>
    c.reds.forEach((r, ri) => {
      if (r.kind === "change") items.push({ cluster: ci, red: ri, path: r.path, time: changeTime(r.path), label: r.label, detail: r.detail, note: c.green.label });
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
  return { index: p, total: n, edited: false, text: `Change ${p + 1} / ${n}`, version: { label: items[p].label }, atStart: p === 0, atEnd: p === n - 1 };
}

/** Move along the timeline: "first" | "prev" | "next" | "latest". Returns the new position. */
function timelineMove(items, pos, moveName) {
  const p = timelinePosition(items, pos);
  if (p == null) return null;
  const np = MOVES[moveName](p, items.length);
  return np < 0 || np >= items.length ? p : np;
}

/** Caption under the graph for the change being shown. */
function timelineCaption(items, pos) {
  const p = timelinePosition(items, pos);
  if (p == null) return "";
  const it = items[p];
  return `${it.note} · Change ${p + 1} of ${items.length} · ${it.detail}`;
}

/** The legend shown in the corner. */
function legendItems(local) {
  return [
    { color: "green", text: local ? "Green: original note (hover to list its history)" : "Green: original notes (hover to list their history)" },
    { color: "red", text: "Red: history (hover to see the original note)" },
  ];
}

module.exports = { CELL, stampOf, buildCluster, layoutClusters, graphSize, greenHoverLines, changeTimeline, timelineState, timelineMove, timelineCaption, legendItems };
