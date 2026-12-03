// Turns log entries into Markdown. No Obsidian APIs.

const { noExt } = require("./text");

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
 *   "Projects/Draft.md" -> "step-log-history/Projects/Draft - Steps History.md"
 */
function noteHistoryPathFor(notePath, folder) {
  const base = String(folder).replace(/\/+$/, "");
  return `${base}/${noExt(notePath)}${STEPS_HISTORY_SUFFIX}.md`;
}

const CHANGES_SUFFIX = " - Changes";

/** The folder holding one .md per Copilot change: "step-log-history/Essay - Changes" */
function changesFolderFor(notePath, folder) {
  return `${String(folder).replace(/\/+$/, "")}/${noExt(notePath)}${CHANGES_SUFFIX}`;
}

/** One Copilot change's file: "step-log-history/Essay - Changes/2026-12-02 194136 - Essay.md" */
function changePathFor(notePath, entry, folder) {
  const stamp = entry.time.split("/").join("-").split(":").join("");
  const name = noExt(notePath).split("/").pop();
  return `${changesFolderFor(notePath, folder)}/${stamp} - ${name}.md`;
}

/** Shared by the Steps History and the change notes. */
function runLines(e) {
  const req = e.request ? "“" + e.request.replace(/[\[\]]/g, "") + "”" : "(no request text)";
  const lines = [`**Asked:** ${req} ([[${noExt(e.conversation)}|chat]])`, ""];
  e.steps.forEach((st, n) => lines.push(`${n + 1}. ${st.tool} (${st.kind})${st.target ? ": " + st.target : ""}`));
  if (e.reply) lines.push("", `*Result:* ${e.reply.replace(/^[>#\s]+/, "")}`);
  return lines;
}

/** One Copilot change to a note, as its own file. */
function renderChangeNote(notePath, entry, { historyPath, formatTime = (t) => t } = {}) {
  const link = `[[${noExt(notePath)}]]`;
  const name = noExt(notePath).split("/").pop();
  return [
    "---",
    `copilot-change-to: "${link}"`,
    `copilot-run: "${entry.time}"`,
    `chat: "[[${noExt(entry.conversation)}]]"`,
    "tags:",
    "  - copilot-step-log",
    "---",
    "",
    `# ${name}: Copilot change`,
    "",
    `**When:** ${formatTime(entry.time)}`,
    `**Note:** ${link}${historyPath ? ` · [[${noExt(historyPath)}|Steps History]]` : ""}`,
    "",
    ...runLines(entry),
    "",
  ].join("\n");
}

/**
 * A note's Steps History: every Copilot run on it, newest first.
 * @param formatTime  (copilotTimestamp) => display text, e.g. Central Time
 * @param linkFor     (entry) => path of that run's change note, or null
 */
function renderNoteHistory(notePath, entries, formatTime = (t) => t, linkFor = () => null) {
  const link = `[[${noExt(notePath)}]]`;
  const name = noExt(notePath).split("/").pop();
  const runs = entries.slice().sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  const lines = [
    "---",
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
    if (change) lines.push(`**Change log:** [[${noExt(change)}|open]]`);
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
  changesFolderFor,
  changePathFor,
  renderChangeNote,
  hasBlock,
  applyBlock,
  removeBlock,
};
