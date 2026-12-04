const test = require("node:test");
const assert = require("node:assert");
const { inlineDiff, lineRanges, diffBadge } = require("../src/core/inline");

test("inline diff: added words are ranges of the current text; removed words sit where they were", () => {
  const before = "Intro stays.\nI beleive in law.\nEnd stays.\n";
  const after = "Intro stays.\nI truly believe in law.\nEnd stays.\n";
  const d = inlineDiff(before, after);
  assert.deepStrictEqual(d.added.map((r) => after.slice(r.from, r.to)), ["truly believe"]);
  assert.deepStrictEqual(d.removed, [{ at: after.indexOf("truly"), text: "beleive" }]);
  assert.deepStrictEqual([...d.lines], [[2, "changed"]], "line 2 has both added and removed text");
  assert.deepStrictEqual(d.stats, { added: 2, removed: 1, lines: 1 });
  assert.strictEqual(diffBadge(d.stats), "+2 −1");
});

test("inline diff: new lines are green, deleted lines red, unchanged lines left alone", () => {
  const before = "a\nold line\nc\n";
  const after = "a\nc\nnew one\nnew two\n";
  const d = inlineDiff(before, after);
  assert.deepStrictEqual(d.added.map((r) => after.slice(r.from, r.to)), ["new one\nnew two"]);
  assert.deepStrictEqual(d.removed.map((r) => r.text), ["old line"]);
  assert.deepStrictEqual([...d.lines].sort(), [[2, "removed"], [3, "added"], [4, "added"]]);
  assert.strictEqual(lineRanges(d.lines), "2–4");
});

test("inline diff: nothing changed, and line ranges read like GitHub's", () => {
  const d = inlineDiff("same\ntext", "same\ntext");
  assert.deepStrictEqual([d.added, d.removed, d.lines.size], [[], [], 0]);
  assert.strictEqual(lineRanges(new Map([[3, "added"], [7, "added"], [8, "removed"], [9, "added"], [12, "added"]])), "3, 7–9, 12");
  // A removal at the very end of the note points at the last line.
  const end = inlineDiff("keep\ndrop", "keep\n");
  assert.deepStrictEqual(end.removed, [{ at: 5, text: "drop" }]);
  assert.deepStrictEqual([...end.lines], [[1, "removed"]]);
});
