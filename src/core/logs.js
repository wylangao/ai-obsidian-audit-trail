// Browsing the step logs with the « ‹ › » bar. No Obsidian APIs.
//
//   AI Evidence/Essay - Steps History.md           a note's Steps History
//   AI Evidence/Essay - Receipts/<time> - Essay.md  one receipt per Copilot change
//
// On the Steps History the bar reads "Log · 3 changes" (‹ opens the newest change);
// on a change file it reads "2 / 3" and steps between changes.

const { MOVES } = require("./versions");
const { STEPS_HISTORY_SUFFIX, CHANGES_SUFFIX, LEGACY_CHANGES_SUFFIX } = require("./render");

/**
 * Which note a step-log file belongs to.
 * @returns {{ notePath: string, kind: "history"|"change" } | null}
 */
function logTarget(path, folder) {
  const base = String(folder).replace(/\/+$/, "") + "/";
  if (!path.startsWith(base) || !path.endsWith(".md")) return null;
  const rel = path.slice(base.length, -3);
  if (rel.endsWith(STEPS_HISTORY_SUFFIX)) return { notePath: rel.slice(0, -STEPS_HISTORY_SUFFIX.length) + ".md", kind: "history" };
  const dir = rel.split("/").slice(0, -1).join("/");
  for (const suffix of [CHANGES_SUFFIX, LEGACY_CHANGES_SUFFIX]) {
    if (dir.endsWith(suffix)) return { notePath: dir.slice(0, -suffix.length) + ".md", kind: "change" };
  }
  return null;
}

/** "…/2026-12-02 194136 - Essay.md" -> epoch ms (local), or NaN */
function changeTime(path) {
  const m = /(\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})(\d{2}) - [^/]*$/.exec(path);
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

/** Change files oldest first (their names start with the time). */
function sortChanges(paths) {
  return paths.slice().sort((a, b) => changeTime(a) - changeTime(b) || (a < b ? -1 : 1));
}

/** Where the bar is: a change's index, or one past the newest for the Steps History. */
function logPosition(changes, currentPath) {
  const i = changes.indexOf(currentPath);
  return i < 0 ? changes.length : i;
}

/** The bar's state on a step-log file (same shape barState() returns, plus `text`). */
function logBarState(changes, currentPath) {
  const n = changes.length;
  const p = logPosition(changes, currentPath);
  if (p === n) {
    return {
      index: n,
      total: n,
      edited: false,
      text: n ? `Log · ${n} change${n === 1 ? "" : "s"}` : "Log · no changes yet",
      version: { label: "Steps History" },
      atStart: n === 0,
      atEnd: true,
    };
  }
  return { index: p, total: n, edited: false, text: `${p + 1} / ${n}`, version: { label: `Change ${p + 1} of ${n}` }, atStart: p === 0, atEnd: p === n - 1 };
}

/** The change file a move leads to, or null. */
function logMove(changes, currentPath, moveName) {
  const pick = MOVES[moveName];
  if (!pick || !changes.length) return null;
  const p = logPosition(changes, currentPath);
  const np = pick(p, changes.length);
  return np >= 0 && np < changes.length && np !== p ? changes[np] : null;
}

module.exports = { logTarget, changeTime, sortChanges, logBarState, logMove };
