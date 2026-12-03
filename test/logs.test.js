const test = require("node:test");
const assert = require("node:assert");
const { logTarget, changeTime, sortChanges, logBarState, logMove } = require("../src/core/logs");

const F = "step-log-history";
const changes = [
  `${F}/Essay - Changes/2026-12-02 193205 - Essay.md`,
  `${F}/Essay - Changes/2026-12-02 154620 - Essay.md`,
  `${F}/Essay - Changes/2026-12-02 194136 - Essay.md`,
];
const sorted = sortChanges(changes);
const HISTORY = `${F}/Essay - Steps History.md`;

test("logTarget finds the note a step log belongs to", () => {
  assert.deepStrictEqual(logTarget(HISTORY, F), { notePath: "Essay.md", kind: "history" });
  assert.deepStrictEqual(logTarget(`${F}/Projects/Draft - Changes/2026-12-02 194136 - Draft.md`, F + "/"), {
    notePath: "Projects/Draft.md",
    kind: "change",
  });
  assert.strictEqual(logTarget("Essay.md", F), null);
  assert.strictEqual(logTarget(`${F}/2026-12-02 193205 - Essay.md`, F), null); // old per-run notes
});

test("change logs sort oldest first by the time in their name", () => {
  assert.deepStrictEqual(sorted.map((p) => p.split("/").pop().slice(0, 17)), ["2026-12-02 154620", "2026-12-02 193205", "2026-12-02 194136"]);
  assert.strictEqual(changeTime(sorted[0]), new Date(2026, 11, 2, 15, 46, 20).getTime());
});

test("on the Steps History the bar reads 'Log · N changes' and ‹ opens the newest", () => {
  const s = logBarState(sorted, HISTORY);
  assert.deepStrictEqual([s.text, s.atStart, s.atEnd], ["Log · 3 changes", false, true]);
  assert.strictEqual(logMove(sorted, HISTORY, "prev"), sorted[2]);
  assert.strictEqual(logMove(sorted, HISTORY, "first"), sorted[0]);
  assert.strictEqual(logMove(sorted, HISTORY, "next"), null);
  assert.strictEqual(logBarState([], HISTORY).text, "Log · no changes yet");
  assert.strictEqual(logBarState([], HISTORY).atStart, true);
  assert.strictEqual(logBarState([sorted[0]], HISTORY).text, "Log · 1 change");
});

test("on a change log the bar reads 'k / N' and steps between changes", () => {
  const s = logBarState(sorted, sorted[1]);
  assert.deepStrictEqual([s.text, s.atStart, s.atEnd], ["2 / 3", false, false]);
  assert.strictEqual(logMove(sorted, sorted[1], "prev"), sorted[0]);
  assert.strictEqual(logMove(sorted, sorted[1], "next"), sorted[2]);
  assert.strictEqual(logMove(sorted, sorted[1], "latest"), sorted[2]);
  assert.strictEqual(logMove(sorted, sorted[0], "prev"), null);
  assert.strictEqual(logBarState(sorted, sorted[0]).atStart, true);
  assert.strictEqual(logBarState(sorted, sorted[2]).atEnd, true);
});
