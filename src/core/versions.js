// A note's version list and the « ‹ › » navigation over it. No Obsidian APIs.
//
// A version is { t, at, label, content, historyPath? }
//   t   = when it was saved, epoch ms (older versions may lack it)
//   at  = Copilot's timestamp text, e.g. "2026/12/02 15:46:08"
// `pos` is the index the bar is showing, or null for "the live note".

const { parseStamp, formatCentral } = require("./text");

/** Directions the bar and commands can move in. */
const MOVES = {
  first: (p) => 0,
  prev: (p) => p - 1,
  next: (p) => p + 1,
  latest: (p, n) => n - 1,
};

/** When a version was saved (epoch ms), or NaN if unknown. */
function versionTime(v) {
  if (!v) return NaN;
  if (typeof v.t === "number") return v.t;
  return parseStamp(v.at);
}

/**
 * Add the before/after versions of one Copilot run. Returns a new list.
 * Copilot saves a chat several times while it works, so the same run can be
 * recorded more than once: if the newest version is already this run's
 * "after" (same meta.runKey), it is updated in place instead of added again.
 */
function addRunVersions(list, before, after, meta, max) {
  const out = list.slice();
  const last = out[out.length - 1];
  if (meta.runKey && last && last.runKey === meta.runKey) {
    if (after !== last.content) out[out.length - 1] = { ...last, t: parseStamp(meta.time), at: meta.time, content: after };
    return out.slice(-max);
  }
  // The run didn't change the note (e.g. its edit was denied): no version.
  if (before != null && after === before) return out.slice(-max);
  const lastContent = () => (out.length ? out[out.length - 1].content : null);
  if (before != null && before !== lastContent()) {
    out.push({ t: parseStamp(meta.requestTime), at: meta.requestTime, label: `Before Copilot: “${meta.request}”`, content: before });
  }
  if (after !== lastContent()) {
    out.push({
      t: parseStamp(meta.time),
      at: meta.time,
      label: `After Copilot: “${meta.request}”`,
      content: after,
      historyPath: meta.historyPath || null,
      runKey: meta.runKey || null,
    });
  }
  return out.slice(-max);
}

/**
 * Move through the versions.
 * If the live text differs from the version being shown, it is saved as a new
 * "Your edits" version first, so typing is never lost.
 * @param {string} moveName  one of the MOVES keys
 * @param {number} now       epoch ms, used to time-stamp "Your edits"
 * @returns {{list: object[], pos: number|null, write: string|null}}
 *          write = text to put in the note, or null when nothing changes
 */
function move(list, pos, live, moveName, now = Date.now()) {
  const pick = MOVES[moveName];
  if (!pick) throw new Error(`Unknown move: ${moveName}`);
  const out = list.slice();
  if (!out.length) return { list: out, pos: null, write: null };

  let p = pos == null ? out.length - 1 : pos;
  if (live !== out[p].content) {
    out.push({ t: now, at: null, label: "Your edits", content: live });
    p = out.length - 1;
  }
  const np = pick(p, out.length);
  if (np < 0 || np >= out.length || np === p) return { list: out, pos: p, write: null };
  return { list: out, pos: np, write: out[np].content };
}

/**
 * What the bar should show for the current state.
 * A note with no Copilot edits yet shows "1 / 1" with every button disabled.
 */
function barState(list, pos, live) {
  if (!list.length) {
    return {
      index: 0,
      total: 1,
      edited: false,
      version: { label: "No Copilot edits yet", at: null, content: live },
      atStart: true,
      atEnd: true,
    };
  }
  const index = pos == null ? list.length - 1 : pos;
  const edited = live !== list[index].content;
  return {
    index,
    total: list.length,
    edited,
    version: list[index],
    atStart: !edited && index <= 0,
    atEnd: edited || index >= list.length - 1,
  };
}

/**
 * Hover text for the bar's counter, with the time in Central Time.
 * @param noteMtime  the note's last-modified time (epoch ms), used when the
 *                   shown text isn't a saved version
 */
function barTooltip(state, noteMtime) {
  if (!state) return "";
  const changed = formatCentral(noteMtime);
  if (state.edited) return `Your current text (not saved as a version yet)\nLast changed: ${changed}`;
  if (state.version.label === "No Copilot edits yet") return `No Copilot edits yet\nLast changed: ${changed}`;
  const when = formatCentral(versionTime(state.version));
  return `Version ${state.index + 1} of ${state.total}: ${state.version.label}\n${when || "Time unknown"}`;
}

/** The newest remembered text from before `timeMs` (with 1s of slack), or null. */
function contentBefore(snapshots, timeMs) {
  let before = null;
  for (const s of snapshots) if (isNaN(timeMs) || s.t < timeMs + 1000) before = s.content;
  return before;
}

module.exports = { MOVES, versionTime, addRunVersions, move, barState, barTooltip, contentBefore };
