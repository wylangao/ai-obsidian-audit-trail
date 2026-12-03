const test = require("node:test");
const assert = require("node:assert");
const { noteHistoryPathFor, renderNoteHistory, renderInlineBlock, applyBlock, removeBlock, hasBlock } = require("../src/core/render");

const run = (time, request) => ({
  time,
  request,
  reply: "Done.",
  steps: [{ tool: "Read", kind: "read", target: "Essay.md" }, { tool: "Edit", kind: "edit", target: "Essay.md" }],
  targets: ["Folder/Essay.md"],
  conversation: "copilot/copilot-conversations/chat.md",
});

test("noteHistoryPathFor mirrors the note's folder and adds ' - Steps History'", () => {
  assert.strictEqual(noteHistoryPathFor("Essay.md", "step-log-history/"), "step-log-history/Essay - Steps History.md");
  assert.strictEqual(noteHistoryPathFor("Projects/Draft.md", "step-log-history"), "step-log-history/Projects/Draft - Steps History.md");
});

test("a new note's Steps History says there are no runs yet", () => {
  const md = renderNoteHistory("Folder/Essay.md", []);
  assert.match(md, /^---\nsteps-history-for: "\[\[Folder\/Essay\]\]"\ncopilot-runs: 0/);
  assert.match(md, /# Essay - Steps History/);
  assert.match(md, /No Copilot runs on \[\[Folder\/Essay\]\] yet/);
});

test("runs are listed newest first with the request, steps and chat link", () => {
  const md = renderNoteHistory("Folder/Essay.md", [run("2026/12/02 15:46:20", "fix the grammar"), run("2026/12/02 19:32:05", "make it red")], (t) => `T(${t})`);
  assert.match(md, /copilot-runs: 2/);
  assert.ok(md.indexOf("T(2026/12/02 19:32:05)") < md.indexOf("T(2026/12/02 15:46:20)"));
  assert.match(md, /\*\*Asked:\*\* “make it red” \(\[\[copilot\/copilot-conversations\/chat\|chat\]\]\)\n\n1\. Read \(read\): Essay\.md\n2\. Edit \(edit\): Essay\.md/);
});

test("applyBlock adds once and replaces; removeBlock restores the note", () => {
  const note = "My essay.\n";
  const block = renderInlineBlock([run("2026/12/02 15:46:20", "fix")]);
  const once = applyBlock(note, block);
  assert.ok(hasBlock(once));
  assert.strictEqual(applyBlock(once, block), once);
  assert.strictEqual(removeBlock(once), note);
});
