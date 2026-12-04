// Turns log entries into Markdown. No Obsidian APIs.

const { noExt, fileStamp, isoFromStamp, timeProperties } = require("./text");

const BLOCK_START = "<!-- copilot-steps:start -->";
const BLOCK_END = "<!-- copilot-steps:end -->";
const BLOCK_RE = /\n*<!-- copilot-steps:start -->[\s\S]*?<!-- copilot-steps:end -->\n?/;

/** Plain Markdown lines for a list of entries (inline mode). */
function renderEntryLines(entries) {
  const lines = [];
  entries.forEach((e, i) => {
    if (i > 0) lines.push("");
    const req = e.request ? "“" + e.request.replace(/[\[\]]/g, "") + "”" : "(no request text)";
    lines.push(`**${e.time}**: ${req} ([[${noExt(e.conversation)}|chat]])`);
    e.steps.forEach((st, n) => {
      lines.push(`${n + 1}. ${st.tool} (${st.kind})${st.target ? ": " + st.target : ""}`);
    });
    if (e.reply) lines.push("", `*Result:* ${e.reply.replace(/^[>#\s]+/, "")}`);
  });
  return lines;
}

/** "Inside the note" mode: a folded callout wrapped in block markers. */
function renderInlineBlock(entries, { startFolded = true } = {}) {
  const body = renderEntryLines(entries).map((l) => (l ? "> " + l : ">"));
  const fold = startFolded ? "-" : "+";
  return [BLOCK_START, `> [!abstract]${fold} Copilot steps (${entries.length})`, ...body, BLOCK_END].join("\n");
}

const STEPS_HISTORY_SUFFIX = " - Steps History";

/**
 * Where a note's Steps History lives. The folder structure is mirrored so notes
 * with the same name in different folders don't collide:
 *   "Projects/Draft.md" -> "AI Evidence/Projects/Draft - Steps History.md"
 */
function noteHistoryPathFor(notePath, folder) {
  const base = String(folder).replace(/\/+$/, "");
  return `${base}/${noExt(notePath)}${STEPS_HISTORY_SUFFIX}.md`;
}

/** Each Copilot change is a receipt. Older versions called these folders " - Changes". */
const CHANGES_SUFFIX = " - Receipts";
const LEGACY_CHANGES_SUFFIX = " - Changes";

/** The folder holding one receipt per Copilot change: "AI Evidence/Essay - Receipts" */
function changesFolderFor(notePath, folder) {
  return `${String(folder).replace(/\/+$/, "")}/${noExt(notePath)}${CHANGES_SUFFIX}`;
}

/** One Copilot change's receipt: "AI Evidence/Essay - Receipts/2026-12-02 194136 - Essay.md" */
function changePathFor(notePath, entry, folder) {
  const stamp = fileStamp(entry.time);
  const name = noExt(notePath).split("/").pop();
  return `${changesFolderFor(notePath, folder)}/${stamp} - ${name}.md`;
}

const SNAPSHOTS_SUFFIX = " - Snapshots";

/** The folder holding the frozen copies of a note: "AI Evidence/Essay - Snapshots" */
function snapshotsFolderFor(notePath, folder) {
  return `${String(folder).replace(/\/+$/, "")}/${noExt(notePath)}${SNAPSHOTS_SUFFIX}`;
}

/**
 * A frozen copy of the note from one Copilot run:
 * "AI Evidence/Essay - Snapshots/2026-12-02 194136 - Before.md" (or "- After.md").
 * Same time stamp as the run's change log.
 */
function snapshotPathFor(notePath, entry, folder, which) {
  const stamp = fileStamp(entry.time);
  return `${snapshotsFolderFor(notePath, folder)}/${stamp} - ${which === "after" ? "After" : "Before"}.md`;
}

/** Shared by the Steps History and the change notes. */
function runLines(e) {
  const req = e.request ? "“" + e.request.replace(/[\[\]]/g, "") + "”" : "(no request text)";
  const lines = [`**Asked:** ${req} ([[${noExt(e.conversation)}|chat]])`, ""];
  e.steps.forEach((st, n) => lines.push(`${n + 1}. ${st.tool} (${st.kind})${st.target ? ": " + st.target : ""}`));
  if (e.reply) lines.push("", `*Result:* ${e.reply.replace(/^[>#\s]+/, "")}`);
  return lines;
}

const yamlText = (t) => JSON.stringify(String(t == null ? "" : t)); // safe for YAML

/**
 * One Copilot change to a note: its receipt.
 * The frontmatter is the record (Obsidian can list receipts as a table):
 * when, which note, the prompt, words removed/added, and the SHA-256
 * fingerprints of the Before/After snapshots taken when the receipt was made.
 *
 * @param proof  { before, after }: fingerprints, or null for receipts made before v0.10
 * @param stats  { removed, added }: words, from core/diff
 * @param diff   "What changed" lines (core/diff.renderDiff)
 * @param links  { before, after }: snapshot paths without ".md"
 */
function renderChangeNote(notePath, entry, { historyPath, formatTime = (t) => t, diff = [], proof = null, stats = null, links = {} } = {}) {
  const link = `[[${noExt(notePath)}]]`;
  const name = noExt(notePath).split("/").pop();
  const fm = [
    "---",
    ...timeProperties(isoFromStamp(entry.time), isoFromStamp(entry.requestTime)),
    `receipt-for: "${link}"`,
    `copilot-run: "${entry.time}"`,
    `prompt: ${yamlText(entry.request)}`,
    `chat: "[[${noExt(entry.conversation)}]]"`,
  ];
  if (stats) fm.push(`words-removed: ${stats.removed}`, `words-added: ${stats.added}`);
  if (proof && proof.before) fm.push(`before-sha256: ${proof.before}`);
  if (proof && proof.after) fm.push(`after-sha256: ${proof.after}`);
  fm.push("tags:", "  - ai-evidence", "  - ai-receipt", "---");
  const lines = [
    ...fm,
    "",
    `# Receipt: ${name}`,
    "",
    `**When:** ${formatTime(entry.time)}`,
    `**Note:** ${link}${historyPath ? ` · [[${noExt(historyPath)}|Steps History]]` : ""}`,
    "",
    ...runLines(entry),
    "",
    ...diff,
  ];
  lines.push("## Proof", "");
  if (proof && (proof.before || proof.after)) {
    lines.push(
      "SHA-256 fingerprints of the snapshots, taken when this receipt was made. If a snapshot is edited later, its fingerprint stops matching. The AI Evidence graph and the **Verify AI Evidence receipts** command check them.",
      "",
      "| Snapshot | Fingerprint (SHA-256) |",
      "| --- | --- |"
    );
    // Inside a table, a link's "|" must be escaped as "\|".
    if (proof.before) lines.push(`| ${links.before ? `[[${links.before}\\|Before (frozen)]]` : "Before"} | \`${proof.before}\` |`);
    if (proof.after) lines.push(`| ${links.after ? `[[${links.after}\\|After]]` : "After"} | \`${proof.after}\` |`);
  } else {
    lines.push("*No fingerprints: this receipt was made before AI Evidence kept snapshots.*");
  }
  lines.push("");
  return lines.join("\n");
}

/**
 * A note's Steps History: every Copilot run on it, newest first.
 * @param formatTime  (copilotTimestamp) => display text, e.g. Central Time
 * @param linkFor     (entry) => path of that run's change note, or null
 * @param created     the "created" property to keep (first time it was written)
 */
function renderNoteHistory(notePath, entries, formatTime = (t) => t, linkFor = () => null, { created = "" } = {}) {
  const link = `[[${noExt(notePath)}]]`;
  const name = noExt(notePath).split("/").pop();
  const runs = entries.slice().sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  const lines = [
    "---",
    // created: when this Steps History was made; prompted: the newest prompt on the note
    ...timeProperties(created, runs.length ? isoFromStamp(runs[0].requestTime || runs[0].time) : ""),
    `steps-history-for: "${link}"`,
    `copilot-runs: ${runs.length}`,
    "tags:",
    "  - copilot-step-log",
    "---",
    "",
    `# ${name}${STEPS_HISTORY_SUFFIX}`,
    "",
    runs.length
      ? `Every Obsidian Copilot run on ${link}, newest first. This note is updated automatically by Copilot Step Log.`
      : `No Copilot runs on ${link} yet. Each run will be added here automatically by Copilot Step Log.`,
  ];
  for (const e of runs) {
    lines.push("", `## ${formatTime(e.time)}`, "");
    const change = linkFor(e);
    if (change) lines.push(`**Receipt:** [[${noExt(change)}|open]]`);
    lines.push(...runLines(e));
  }
  lines.push("");
  return lines.join("\n");
}

function hasBlock(noteText) {
  return BLOCK_RE.test(noteText);
}

/** Insert the managed block at the end of a note, or replace the existing one. */
function applyBlock(noteText, block) {
  if (hasBlock(noteText)) return noteText.replace(BLOCK_RE, "\n\n" + block + "\n");
  return noteText.replace(/\s*$/, "") + "\n\n" + block + "\n";
}

/** Remove the managed block (left by older versions or inline mode). */
function removeBlock(noteText) {
  return noteText.replace(BLOCK_RE, "\n").replace(/\s*$/, "\n");
}

module.exports = {
  BLOCK_START,
  BLOCK_END,
  renderEntryLines,
  renderInlineBlock,
  STEPS_HISTORY_SUFFIX,
  noteHistoryPathFor,
  renderNoteHistory,
  CHANGES_SUFFIX,
  LEGACY_CHANGES_SUFFIX,
  changesFolderFor,
  changePathFor,
  SNAPSHOTS_SUFFIX,
  snapshotsFolderFor,
  snapshotPathFor,
  renderChangeNote,
  hasBlock,
  applyBlock,
  removeBlock,
};
