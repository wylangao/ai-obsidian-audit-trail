// Reads Obsidian Copilot's saved conversation notes. No Obsidian APIs.
//
// Copilot saves each chat as a note. Every message ends with a timestamp line,
// and carries a hidden metadata tag:
//   **user**: fix the grammar
//   <!-- copilot-message {"notes":["Essay.md"]} -->
//   [Timestamp: 2026/12/02 15:46:08]
//
//   **ai**: Done.
//   <!-- copilot-message {"tools":["Read (read): Essay.md","Edit (edit): Essay.md"]} -->
//   [Timestamp: 2026/12/02 15:46:20]

const { oneLine } = require("./text");

const MESSAGE_RE = /^\*\*(user|ai)\*\*:([\s\S]*?)^\[Timestamp: ([^\]]+)\]/gm;
const META_RE = /<!-- copilot-message (\{[\s\S]*?\}) -->/;
const STEP_RE = /^(.+?) \(([^)]+)\)(?::\s*(.+))?$/;

/** Read simple `key: value` pairs from YAML frontmatter. */
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const fm = {};
  if (!m) return fm;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*"?(.*?)"?\s*$/.exec(line);
    if (kv) fm[kv[1]] = kv[2];
  }
  return fm;
}

/** "Edit (edit): Folder/Note.md" -> { tool: "Edit", kind: "edit", target: "Folder/Note.md" } */
function parseStep(s) {
  const m = STEP_RE.exec(String(s).trim());
  if (!m) return { tool: String(s).trim(), kind: "other", target: null };
  return { tool: m[1], kind: m[2], target: m[3] ? m[3].trim() : null };
}

/** Split a conversation into messages: { role, body, meta, time }. */
function parseMessages(text) {
  const out = [];
  let m;
  MESSAGE_RE.lastIndex = 0;
  while ((m = MESSAGE_RE.exec(text))) {
    let body = m[2];
    let meta = {};
    const mm = META_RE.exec(body);
    if (mm) {
      try { meta = JSON.parse(mm[1]); } catch (e) { meta = {}; }
      body = body.replace(mm[0], "");
    }
    out.push({ role: m[1], body: body.trim(), meta, time: m[3].trim() });
  }
  return out;
}

/**
 * One log entry per AI reply that used tools.
 * @param {string} text        the conversation note's text
 * @param {string} sourcePath  the conversation note's vault path
 * @param {{logReadOnlyNotes?: boolean, logFolder?: string}} opts
 */
function parseConversation(text, sourcePath, opts = {}) {
  const fm = parseFrontmatter(text);
  const session = fm.sessionId || fm.epoch || sourcePath;
  const historyPrefix = String(opts.logFolder || "step-log-history").replace(/\/+$/, "") + "/";
  const entries = [];
  let lastUser = null;
  let aiIndex = 0;

  for (const msg of parseMessages(text)) {
    if (msg.role === "user") {
      lastUser = { text: msg.body, notes: Array.isArray(msg.meta.notes) ? msg.meta.notes : [], time: msg.time };
      continue;
    }
    aiIndex++;
    const tools = Array.isArray(msg.meta.tools) ? msg.meta.tools : [];
    if (!tools.length) continue;

    const steps = tools.map(parseStep);
    const targets = new Set(lastUser ? lastUser.notes : []);
    for (const st of steps) {
      if (st.target && (st.kind === "edit" || opts.logReadOnlyNotes)) targets.add(st.target);
    }

    entries.push({
      key: `${session}|${aiIndex}|${msg.time}`,
      time: msg.time,
      requestTime: lastUser ? lastUser.time : msg.time,
      request: lastUser ? oneLine(lastUser.text, 200) : "",
      reply: oneLine(msg.body.split(/\r?\n/).find((l) => l.trim()) || "", 160),
      steps,
      edited: steps.filter((s) => s.kind === "edit" && s.target).map((s) => s.target),
      targets: [...targets].filter((t) => /\.md$/i.test(t) && !t.startsWith(historyPrefix)),
      conversation: sourcePath,
    });
  }
  return entries;
}

/** True if a re-parsed entry has the same steps, reply and notes as before. */
function sameEntry(a, b) {
  const sig = (e) => JSON.stringify([e.steps, e.reply, e.targets]);
  return sig(a) === sig(b);
}

module.exports = { parseFrontmatter, parseStep, parseMessages, parseConversation, sameEntry };
