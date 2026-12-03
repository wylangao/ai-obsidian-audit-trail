const test = require("node:test");
const assert = require("node:assert");
const { addRunVersions, move, barState, barTooltip, versionTime, contentBefore } = require("../src/core/versions");
const { formatCentral } = require("../src/core/text");

const v = (...contents) => contents.map((content) => ({ content }));
const texts = (list) => list.map((x) => x.content);

test("addRunVersions adds before and after, without duplicates", () => {
  let list = addRunVersions([], "mine", "copilot 1", { request: "fix" }, 60);
  assert.deepStrictEqual(texts(list), ["mine", "copilot 1"]);
  list = addRunVersions(list, "copilot 1", "copilot 2", { request: "improve" }, 60);
  assert.deepStrictEqual(texts(list), ["mine", "copilot 1", "copilot 2"]);
  assert.match(list[2].label, /^After Copilot: “improve”/);
});

test("addRunVersions keeps only the newest `max`", () => {
  const list = addRunVersions(v("a", "b", "c"), "c", "d", { request: "x" }, 3);
  assert.deepStrictEqual(texts(list), ["b", "c", "d"]);
});

test("prev / next step one at a time and stop at the ends", () => {
  const list = v("v0", "v1", "v2");
  let r = move(list, null, "v2", "prev");
  assert.deepStrictEqual([r.pos, r.write], [1, "v1"]);
  r = move(r.list, r.pos, "v1", "prev");
  assert.deepStrictEqual([r.pos, r.write], [0, "v0"]);
  r = move(r.list, r.pos, "v0", "prev");
  assert.deepStrictEqual([r.pos, r.write], [0, null]);
  r = move(r.list, r.pos, "v0", "next");
  assert.deepStrictEqual([r.pos, r.write], [1, "v1"]);
});

test("first / latest jump to the ends", () => {
  const list = v("v0", "v1", "v2", "v3");
  assert.strictEqual(move(list, null, "v3", "first").write, "v0");
  assert.strictEqual(move(list, 0, "v0", "latest").write, "v3");
  assert.strictEqual(move(list, null, "v3", "latest").write, null);
});

test("typing in a shown version is saved before moving", () => {
  const r = move(v("v0", "v1"), 0, "v0 + typing", "latest");
  assert.deepStrictEqual(texts(r.list), ["v0", "v1", "v0 + typing"]);
  assert.strictEqual(r.pos, 2); // already the newest, so nothing to write
  assert.strictEqual(r.write, null);
  const back = move(v("v0", "v1"), 1, "v1 + typing", "first");
  assert.strictEqual(back.write, "v0");
  assert.strictEqual(back.list.length, 3);
});

test("unknown move names throw", () => {
  assert.throws(() => move(v("a"), null, "a", "sideways"));
});

test("barState drives the counter and disabled buttons", () => {
  const list = v("v0", "v1", "v2");
  assert.deepStrictEqual(
    (({ index, total, edited, atStart, atEnd }) => ({ index, total, edited, atStart, atEnd }))(barState(list, null, "v2")),
    { index: 2, total: 3, edited: false, atStart: false, atEnd: true }
  );
  assert.strictEqual(barState(list, 0, "v0").atStart, true);
  const edited = barState(list, 1, "changed");
  assert.strictEqual(edited.edited, true);
  assert.strictEqual(edited.atEnd, true);
  const none = barState([], null, "x"); // a note Copilot hasn't edited yet
  assert.deepStrictEqual([none.index, none.total, none.edited, none.atStart, none.atEnd], [0, 1, false, true, true]);
  assert.strictEqual(none.version.label, "No Copilot edits yet");
});

test("contentBefore picks the newest text from before the request", () => {
  const snaps = [{ t: 1000, content: "a" }, { t: 5000, content: "b" }, { t: 9000, content: "c" }];
  assert.strictEqual(contentBefore(snaps, 6000), "b");
  assert.strictEqual(contentBefore(snaps, 0), null); // nothing remembered before the request
  assert.strictEqual(contentBefore(snaps, 500), "a"); // 1s of slack: Copilot timestamps are whole seconds
  assert.strictEqual(contentBefore(snaps, NaN), "c");
});

test("formatCentral shows Central Time with CST/CDT", () => {
  // 2026-12-02 21:46:08 UTC = 3:46:08 PM CST (winter)
  assert.strictEqual(formatCentral(Date.UTC(2026, 11, 2, 21, 46, 8)), "Dec 2, 2026, 3:46:08 PM CST");
  // 2026-07-01 17:00:00 UTC = 12:00:00 PM CDT (summer)
  assert.strictEqual(formatCentral(Date.UTC(2026, 6, 1, 17, 0, 0)), "Jul 1, 2026, 12:00:00 PM CDT");
  assert.strictEqual(formatCentral(NaN), "");
});

test("versions are time-stamped; older ones fall back to Copilot's timestamp", () => {
  const list = addRunVersions([], "mine", "copilot", { requestTime: "2026/12/02 15:46:08", time: "2026/12/02 15:46:20", request: "fix" }, 60);
  assert.strictEqual(versionTime(list[0]), new Date(2026, 11, 2, 15, 46, 8).getTime());
  assert.strictEqual(versionTime({ at: "2026/12/02 15:46:20" }), new Date(2026, 11, 2, 15, 46, 20).getTime());
  const r = move(list, null, "typed", "first", 12345);
  assert.strictEqual(r.list[2].t, 12345);
});

test("barTooltip names the version and its Central time", () => {
  const t = Date.UTC(2026, 11, 2, 21, 46, 20);
  const list = [{ t: 0, label: "Before", content: "a" }, { t, label: "After Copilot: “fix”", content: "b" }];
  assert.strictEqual(barTooltip(barState(list, null, "b"), 0), "Version 2 of 2: After Copilot: “fix”\nDec 2, 2026, 3:46:20 PM CST");
  assert.match(barTooltip(barState(list, null, "typed"), t), /^Your current text .*\nLast changed: Dec 2, 2026, 3:46:20 PM CST$/);
  assert.strictEqual(barTooltip(barState([], null, "x"), t), "No Copilot edits yet\nLast changed: Dec 2, 2026, 3:46:20 PM CST");
});

test("the same run recorded twice updates its 'after' instead of adding versions", () => {
  const meta = { requestTime: "2026/12/02 19:32:05", time: "2026/12/02 19:32:05", request: "fix", runKey: "s|1" };
  let list = addRunVersions([], "draft", "half done", meta, 60);
  list = addRunVersions(list, "draft", "all done", meta, 60);
  assert.deepStrictEqual(texts(list), ["draft", "all done"]);
  list = addRunVersions(list, "all done", "next run", { ...meta, runKey: "s|2" }, 60);
  assert.deepStrictEqual(texts(list), ["draft", "all done", "next run"]);
});

test("a run that didn't change the note (edit denied) adds no version", () => {
  const denied = { requestTime: "2026/12/02 20:29:58", time: "2026/12/02 20:29:58", request: "fix the grammar", runKey: "s|1" };
  let list = addRunVersions([], "original", "original", denied, 60);
  assert.deepStrictEqual(list, []);
  // The next run that does change it is labelled correctly: before = the original.
  const red = { requestTime: "2026/12/02 20:31:30", time: "2026/12/02 20:31:30", request: "highlight verbs", runKey: "s|2" };
  list = addRunVersions(list, "original", "red verbs", red, 60);
  assert.deepStrictEqual(texts(list), ["original", "red verbs"]);
  assert.strictEqual(list[0].label, "Before Copilot: “highlight verbs”");
  assert.strictEqual(list[1].label, "After Copilot: “highlight verbs”");
});
