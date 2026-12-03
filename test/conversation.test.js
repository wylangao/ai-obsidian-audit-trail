const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { parseConversation, parseStep } = require("../src/core/conversation");
const { parseStamp } = require("../src/core/text");

const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "conversation.md"), "utf8");
const SOURCE = "copilot/copilot-conversations/test.md";

test("parseStep splits tool, kind and target", () => {
  assert.deepStrictEqual(parseStep("Edit (edit): Folder/Note.md"), { tool: "Edit", kind: "edit", target: "Folder/Note.md" });
  assert.deepStrictEqual(parseStep("Grep (read)"), { tool: "Grep", kind: "read", target: null });
  assert.deepStrictEqual(parseStep("weird"), { tool: "weird", kind: "other", target: null });
});

test("one entry per AI reply that used tools", () => {
  const entries = parseConversation(fixture, SOURCE);
  assert.strictEqual(entries.length, 2); // the reply without tools is skipped
  const [a, b] = entries;
  assert.strictEqual(a.request, "fix the grammar");
  assert.strictEqual(a.requestTime, "2026/12/02 15:46:08");
  assert.deepStrictEqual(a.steps.map((s) => s.tool), ["Read", "Write"]);
  assert.deepStrictEqual(a.edited, ["Essay.md"]);
  assert.deepStrictEqual(a.targets, ["Essay.md"]);
  assert.strictEqual(b.request, "put the changes in a new note");
  assert.strictEqual(b.reply, "I made a new note, [[Essay Notes]].");
});

test("targets = attached notes + edited notes; read-only notes only when asked", () => {
  const [, b] = parseConversation(fixture, SOURCE);
  assert.deepStrictEqual(b.targets, ["Essay.md", "Essay Notes.md"]);
  const [, withReads] = parseConversation(fixture, SOURCE, { logReadOnlyNotes: true });
  assert.ok(withReads.targets.includes("Notes/Other.md"));
});

test("entry keys are stable across re-parsing", () => {
  const k1 = parseConversation(fixture, SOURCE).map((e) => e.key);
  const k2 = parseConversation(fixture, SOURCE).map((e) => e.key);
  assert.deepStrictEqual(k1, k2);
  assert.ok(k1[0].startsWith("test-session-1|"));
});

test("history notes are never targets", () => {
  const text = fixture.replace("Write (edit): Essay Notes.md", "Write (edit): step-log-history/x.md");
  const [, b] = parseConversation(text, SOURCE);
  assert.ok(!b.targets.some((t) => t.startsWith("step-log-history/")));
});

test("parseStamp reads Copilot timestamps as local time", () => {
  assert.strictEqual(parseStamp("2026/12/02 15:46:08"), new Date(2026, 11, 2, 15, 46, 8).getTime());
  assert.ok(Number.isNaN(parseStamp("not a time")));
});
