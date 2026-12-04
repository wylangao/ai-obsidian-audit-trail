// GitHub-style diff inside the open note: which parts of the note's current
// text the AI added (green) and where text was removed (red), with the line
// numbers they're on. No Obsidian APIs (the editor drawing is obsidian/DiffHighlight.js).
//
// "Before" is the note frozen before the latest AI change (its Before snapshot);
// "after" is the note's text now.

const { diffTokens } = require("./diff");

/** Lines with their "\n", so token lengths add up to text offsets. */
const linesOf = (text) => String(text == null ? "" : text).match(/[^\n]*\n|[^\n]+$/g) || [];
const wordsOf = (text) => text.match(/\s+|[^\s]+/g) || [];

/**
 * @returns {{
 *   added:   [{ from, to }],   ranges of the current text that are new (merged)
 *   removed: [{ at, text }],   text that was removed, and where it used to sit
 *   lines:   Map<lineNumber, "added" | "removed" | "changed">,  1-based, in the current text
 *   stats:   { added, removed, lines }  words added/removed, changed line count
 * }}
 */
function inlineDiff(before, after) {
  const added = [];
  const removed = [];
  let pos = 0; // offset in `after`
  let block = null; // a run of removed/added lines, word-diffed together
  const flush = () => {
    if (!block) return;
    const ops = diffTokens(wordsOf(block.del.join("")), wordsOf(block.add.join("")));
    let p = block.start;
    for (const o of ops) {
      if (o.op === "same") p += o.text.length;
      else if (o.op === "add") {
        if (o.text.trim()) pushRange(added, p, p + o.text.length);
        else if (added.length && added[added.length - 1].to === p) added[added.length - 1].to = p + o.text.length; // space inside an addition
        p += o.text.length;
      } else if (o.text.trim()) {
        const last = removed[removed.length - 1];
        if (last && last.at === p) last.text += (last.text ? " " : "") + o.text.trim();
        else removed.push({ at: p, text: o.text.trim() });
      }
    }
    block = null;
  };
  for (const o of diffTokens(linesOf(before), linesOf(after))) {
    if (o.op === "same") {
      flush();
      pos += o.text.length;
      continue;
    }
    if (!block) block = { start: pos, del: [], add: [] };
    if (o.op === "add") {
      block.add.push(o.text);
      pos += o.text.length;
    } else block.del.push(o.text);
  }
  flush();
  // Trim trailing whitespace/newlines off added ranges (the highlight ends at the last word).
  const text = String(after == null ? "" : after);
  for (const r of added) while (r.to > r.from && /\s/.test(text[r.to - 1])) r.to--;
  const addedRanges = added.filter((r) => r.to > r.from);

  const lineAt = lineFinder(text);
  const lines = new Map();
  const mark = (n, kind) => lines.set(n, lines.has(n) && lines.get(n) !== kind ? "changed" : kind);
  for (const r of addedRanges) for (let n = lineAt(r.from); n <= lineAt(Math.max(r.from, r.to - 1)); n++) mark(n, "added");
  for (const r of removed) mark(lineAt(Math.min(r.at, Math.max(0, text.length - 1))), "removed");

  const count = (s) => (s.match(/\S+/g) || []).length;
  return {
    added: addedRanges,
    removed,
    lines,
    stats: {
      added: addedRanges.reduce((n, r) => n + count(text.slice(r.from, r.to)), 0),
      removed: removed.reduce((n, r) => n + count(r.text), 0),
      lines: lines.size,
    },
  };
}

function pushRange(list, from, to) {
  const last = list[list.length - 1];
  if (last && last.to >= from) last.to = Math.max(last.to, to);
  else list.push({ from, to });
}

/** offset -> 1-based line number */
function lineFinder(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** "3, 7–9, 12": changed line numbers as short ranges. */
function lineRanges(lines) {
  const nums = [...lines.keys()].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
    i = j;
  }
  return out.join(", ");
}

/** The badge in the note's toolbar, like GitHub's "+12 −3". */
function diffBadge(stats) {
  return `+${stats.added} −${stats.removed}`;
}

module.exports = { inlineDiff, lineRanges, diffBadge };
