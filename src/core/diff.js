// What a Copilot change did to a note: a line diff, with a word diff inside
// each changed paragraph. No Obsidian APIs.
//
// Rendered into the change log as HTML, so the note's own Markdown shows as
// plain text (evidence, not a second copy of the note):
//   removed words: red with a line through, added words: green.

/**
 * Longest-common-subsequence diff of two token lists.
 * @returns [{ op: "same"|"del"|"add", text }] in order
 */
function diffTokens(a, b) {
  // Skip the shared start and end first: most edits touch a small part of a note.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const head = a.slice(0, start).map((text) => ({ op: "same", text }));
  const tail = a.slice(a.length - end).map((text) => ({ op: "same", text }));
  const mid = lcsDiff(a.slice(start, a.length - end), b.slice(start, b.length - end));
  return head.concat(mid, tail);
}

/** Too many token pairs to compare one by one: show it as removed + added. */
const MAX_PAIRS = 4e6;

function lcsDiff(a, b) {
  const n = a.length;
  const m = b.length;
  if (n * m > MAX_PAIRS) return a.map((text) => ({ op: "del", text })).concat(b.map((text) => ({ op: "add", text })));
  // lcs[i][j] = LCS length of a[i:] and b[j:]
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push({ op: "same", text: a[i++] }), j++;
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ op: "del", text: a[i++] });
    else out.push({ op: "add", text: b[j++] });
  }
  while (i < n) out.push({ op: "del", text: a[i++] });
  while (j < m) out.push({ op: "add", text: b[j++] });
  return out;
}

const lines = (text) => String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
/** Words and the spaces between them, so joining the tokens gives the line back. */
const words = (line) => line.match(/\s+|[^\s]+/g) || [];

/**
 * Group a line diff into hunks: each run of removed/added lines.
 * @returns [{ removed: [line], added: [line] }]
 */
function changedBlocks(before, after) {
  const ops = diffTokens(lines(before), lines(after));
  const blocks = [];
  let cur = null;
  for (const o of ops) {
    if (o.op === "same") {
      cur = null;
      continue;
    }
    if (!cur) blocks.push((cur = { removed: [], added: [] }));
    (o.op === "del" ? cur.removed : cur.added).push(o.text);
  }
  return blocks.filter((b) => b.removed.some((l) => l.trim()) || b.added.some((l) => l.trim()));
}

/** Word counts for the summary line. */
function diffStats(before, after) {
  const blocks = changedBlocks(before, after);
  let removed = 0;
  let added = 0;
  for (const b of blocks) {
    for (const o of diffTokens(words(b.removed.join("\n")), words(b.added.join("\n")))) {
      if (!o.text.trim()) continue;
      if (o.op === "del") removed++;
      else if (o.op === "add") added++;
    }
  }
  return { blocks: blocks.length, removed, added };
}

const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One changed paragraph as HTML: unchanged words plain, removed red, added green. */
function blockHtml(block) {
  const ops = diffTokens(words(block.removed.join(" ")), words(block.added.join(" ")));
  let html = "";
  const isDelWord = (o) => o && o.op === "del" && o.text.trim();
  ops.forEach((o, k) => {
    const t = escapeHtml(o.text);
    if (o.op === "same") html += t;
    else if (!o.text.trim()) {
      // Spacing: keep added spaces, and removed spaces between two removed words
      // (so "b c" stays readable); drop other removed spacing.
      if (o.op === "add" || (isDelWord(ops[k - 1]) && isDelWord(ops[k + 1]))) html += t;
    }
    else html += o.op === "del" ? `<del class="csl-del">${t}</del>` : `<ins class="csl-ins">${t}</ins>`;
  });
  // Merge neighbors like <del>a</del> <del>b</del> into one run.
  return html.replace(/<\/del>(\s*)<del class="csl-del">/g, "$1").replace(/<\/ins>(\s*)<ins class="csl-ins">/g, "$1");
}

/**
 * The "What changed" section of a change log.
 * @param before  the note frozen just before the prompt (null if unknown)
 * @param after   the note just after the run
 * @param links   { before, after }: snapshot note paths without ".md", for links
 * @returns Markdown lines
 */
function renderDiff(before, after, links = {}) {
  const out = ["## What changed", ""];
  if (links.before || links.after) {
    const parts = [];
    if (links.before) parts.push(`[[${links.before}|Before (frozen)]]`);
    if (links.after) parts.push(`[[${links.after}|After]]`);
    out.push(`**Snapshots:** ${parts.join(" · ")}`, "");
  }
  if (before == null) {
    out.push("*The note's text from before this prompt wasn't captured, so there is nothing to compare.*", "");
    return out;
  }
  const blocks = changedBlocks(before, after);
  if (!blocks.length) {
    out.push("*No change to the note's text.*", "");
    return out;
  }
  const s = diffStats(before, after);
  out.push(
    `${s.blocks} paragraph${s.blocks === 1 ? "" : "s"} changed · ${s.removed} word${s.removed === 1 ? "" : "s"} removed · ${s.added} word${s.added === 1 ? "" : "s"} added`,
    ""
  );
  // One HTML block with no blank lines inside, so Obsidian keeps it together.
  out.push('<div class="csl-diff">', ...blocks.map((b) => `<p>${blockHtml(b)}</p>`), "</div>", "");
  return out;
}

module.exports = { diffTokens, changedBlocks, diffStats, blockHtml, renderDiff };
