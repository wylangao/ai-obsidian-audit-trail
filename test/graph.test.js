const test = require("node:test");
const assert = require("node:assert");
const { stampOf, buildCluster, layoutClusters, graphSize, greenHoverLines, legendItems } = require("../src/core/graph");

const F = "step-log-history";
const changes = [`${F}/Essay - Changes/2026-12-02 202958 - Essay.md`, `${F}/Essay - Changes/2026-12-02 203130 - Essay.md`];
const entries = [{ time: "2026/12/02 20:31:30", request: "highlight every verb in red" }];
const cluster = buildCluster("Demo/Essay.md", `${F}/Demo/Essay - Steps History.md`, changes, entries);

test("a cluster: the original note is green, its Steps History and change logs are red", () => {
  assert.deepStrictEqual(cluster.green, { kind: "original", path: "Demo/Essay.md", label: "Essay", color: "green" });
  assert.deepStrictEqual(cluster.reds.map((r) => r.label), ["Steps History", "Change 1", "Change 2"]);
  assert.strictEqual(cluster.reds[0].detail, "2 changes");
  // Each change shows its time in Central Time, and what was asked when known.
  assert.strictEqual(cluster.reds[1].detail, "Dec 2, 2026, 8:29:58 PM CST");
  assert.strictEqual(cluster.reds[2].detail, "Dec 2, 2026, 8:31:30 PM CST · “highlight every verb in red”");
  assert.strictEqual(stampOf("2026/12/02 20:31:30"), "2026-12-02 203130");
});

test("hovering the green dot lists every red item", () => {
  assert.deepStrictEqual(greenHoverLines(cluster), [
    "Essay: 3 history items",
    "Steps History: 2 changes",
    "Change 1: Dec 2, 2026, 8:29:58 PM CST",
    "Change 2: Dec 2, 2026, 8:31:30 PM CST · “highlight every verb in red”",
  ]);
  assert.deepStrictEqual(greenHoverLines(buildCluster("New.md", null, [])), ["New: not changed by AI yet"]);
});

test("layout: red dots circle the green dot without overlapping; clusters sit in a grid", () => {
  const [laid] = layoutClusters([cluster]);
  const { x, y } = laid.green;
  for (const r of laid.reds) assert.ok(Math.abs(Math.hypot(r.x - x, r.y - y) - 110) < 1e-6);
  const many = buildCluster("Big.md", "h.md", Array.from({ length: 40 }, (_, i) => `${F}/Big - Changes/2026-12-02 2${String(i).padStart(5, "0")} - Big.md`));
  const [big] = layoutClusters([many]);
  const gap = Math.hypot(big.reds[0].x - big.reds[1].x, big.reds[0].y - big.reds[1].y);
  assert.ok(gap >= 30, `dots ${gap.toFixed(1)} apart`);
  const four = layoutClusters([cluster, cluster, cluster, cluster]);
  assert.ok(four[3].green.y > four[0].green.y, "4th cluster on a new row");
  const size = graphSize(four);
  assert.ok(size.w >= 1260 && size.h >= 680);
});

test("legend explains the colors and the hovers", () => {
  const [green, red] = legendItems(true);
  assert.strictEqual(green.color, "green");
  assert.match(green.text, /^Green: note changed by AI/);
  assert.strictEqual(red.color, "red");
  assert.match(red.text, /^Red: history/);
});

test("timeline: every change in time order; « ‹ › » move through them", () => {
  const { changeTimeline, timelineState, timelineMove } = require("../src/core/graph");
  const other = buildCluster("Other.md", `${F}/Other - Steps History.md`, [`${F}/Other - Changes/2026-12-02 203000 - Other.md`]);
  const items = changeTimeline([cluster, other]);
  assert.deepStrictEqual(items.map((i) => `${i.note} ${i.label}`), ["Essay Change 1", "Other Change 1", "Essay Change 2"]);
  // Opens on the latest change.
  const s = timelineState(items, null);
  assert.deepStrictEqual([s.index, s.text, s.atStart, s.atEnd], [2, "Change 3 / 3", false, true]);
  assert.strictEqual(timelineMove(items, null, "prev"), 1);
  assert.strictEqual(timelineMove(items, 1, "first"), 0);
  assert.strictEqual(timelineMove(items, 0, "prev"), 0); // stays at the start
  assert.strictEqual(timelineMove(items, 0, "latest"), 2);
  assert.strictEqual(timelineState([], null), null);
  // The time shows before the counter; hovering shows the prompt.
  assert.strictEqual(timelineState(items, 0).stamp, "Dec 2, 2026, 8:29:58 PM CST");
});

test("timeline hover: shows the prompt behind the change, or says none was logged", () => {
  const { changeTimeline, timelinePrompt } = require("../src/core/graph");
  const c = buildCluster("Essay.md", `${F}/Essay - Steps History.md`, [`${F}/Essay - Changes/2026-12-02 202958 - Essay.md`],
    [{ time: "2026/12/02 20:29:58", request: "make the verbs red" }]);
  const items = changeTimeline([c]);
  assert.strictEqual(timelinePrompt(items, null), "Prompt: “make the verbs red”");
  const bare = changeTimeline([buildCluster("Other.md", null, [`${F}/Other - Changes/2026-12-02 203000 - Other.md`])]);
  assert.strictEqual(timelinePrompt(bare, null), "Other · Change 1: no prompt logged");
  assert.strictEqual(timelinePrompt([], null), "");
});

test("notes AI hasn't changed are lone gray dots; changed notes stay green with red history", () => {
  const gray = buildCluster("Plain.md", `${F}/Plain - Steps History.md`, []);
  assert.strictEqual(gray.green.color, "gray");
  assert.deepStrictEqual(gray.reds, [], "an empty Steps History isn't shown");
  assert.strictEqual(cluster.green.color, "green");
  const [, , grayItem, flagged] = legendItems(false);
  assert.strictEqual(flagged.color, "flagged");
  assert.deepStrictEqual(grayItem, { color: "gray", text: "Gray: not changed by AI yet" });
});

test("the graph shows the open note's branch: its folder and the folders inside it", () => {
  const { notesInBranch } = require("../src/core/graph");
  const all = ["A.md", "Law/Essay.md", "Law/Notes.md", "Law/Drafts/Old.md", "Lawyer/X.md", "Work/Y.md"];
  const changed = (p) => p === "Law/Notes.md";
  const local = notesInBranch(all, "Law/Essay.md", changed);
  assert.deepStrictEqual(local.paths, ["Law/Notes.md", "Law/Drafts/Old.md", "Law/Essay.md"], "changed first; not the look-alike Lawyer/ folder");
  assert.strictEqual(local.folder, "Law");
  assert.strictEqual(notesInBranch(all, null).paths.length, 6, "no note open: every note");
  assert.strictEqual(notesInBranch(all, "A.md").paths.length, 6, "a note at the top: the whole vault");
  // Capped: changed notes and the open note are kept.
  const capped = notesInBranch(all, "Work/Y.md", changed, 2);
  assert.deepStrictEqual(capped, { paths: ["Work/Y.md"], total: 1, folder: "Work" });
  const top = notesInBranch(all, "A.md", changed, 2);
  assert.ok(top.paths.includes("Law/Notes.md") && top.paths.includes("A.md") && top.total === 6);
});

test("timeline: a note is gray until the timeline reaches its first AI change", () => {
  const { notYetChanged } = require("../src/core/graph");
  // Changes in time order: Essay (cluster 0), Other (cluster 1), Essay again.
  const items = [{ cluster: 0 }, { cluster: 1 }, { cluster: 0 }];
  assert.deepStrictEqual([...notYetChanged(items, 0)], [1], "at change 1, Other isn't changed yet");
  assert.deepStrictEqual([...notYetChanged(items, 1)], []);
  assert.deepStrictEqual([...notYetChanged(items, null)], [], "at the latest change, every changed note is green");
  assert.deepStrictEqual([...notYetChanged([], null)], []);
});

test("hovering a red dot names its note, then what the dot is", () => {
  const { redHoverLines } = require("../src/core/graph");
  assert.deepStrictEqual(redHoverLines(cluster, cluster.reds[0]), ["Essay: Steps History", "2 changes"]);
  assert.deepStrictEqual(redHoverLines(cluster, cluster.reds[2]), ["Essay: Change 2", "Dec 2, 2026, 8:31:30 PM CST · “highlight every verb in red”"]);
  assert.deepStrictEqual(redHoverLines(cluster, cluster.reds[2], "✔ Verified").slice(-1), ["✔ Verified"]);
  assert.ok(cluster.reds[2].entry, "a receipt dot knows its run, so its fingerprints can be checked");
});

test("layout: lone gray dots pack closely below the notes that have history", () => {
  const changed = buildCluster("A.md", "h.md", ["AI Evidence/A - Receipts/2026-12-02 101010 - A.md"]);
  const grays = Array.from({ length: 40 }, (_, i) => buildCluster(`G${i}.md`, null, []));
  const laid = layoutClusters([changed, ...grays]);
  const lowestRed = Math.max(...laid[0].reds.map((r) => r.y));
  assert.ok(laid.slice(1).every((c) => c.green.y > lowestRed - 1), "gray dots sit below the changed note's cell");
  const gap = Math.hypot(laid[1].green.x - laid[2].green.x, laid[1].green.y - laid[2].green.y);
  assert.ok(gap < 200, `gray dots ${gap}px apart, not a full cell`);
  const size = graphSize(laid);
  assert.ok(size.h < 1600, `40 gray notes fit in ${size.h}px, not 14 rows of cells`);
});
