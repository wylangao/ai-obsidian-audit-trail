const test = require("node:test");
const assert = require("node:assert");
const { stampOf, buildCluster, layoutClusters, graphSize, greenHoverLines, legendItems } = require("../src/core/graph");

const F = "step-log-history";
const changes = [`${F}/Essay - Changes/2026-12-02 202958 - Essay.md`, `${F}/Essay - Changes/2026-12-02 203130 - Essay.md`];
const entries = [{ time: "2026/12/02 20:31:30", request: "highlight every verb in red" }];
const cluster = buildCluster("Demo/Essay.md", `${F}/Demo/Essay - Steps History.md`, changes, entries);

test("a cluster: the original note is green, its Steps History and change logs are red", () => {
  assert.deepStrictEqual(cluster.green, { kind: "original", path: "Demo/Essay.md", label: "Essay" });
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
  assert.deepStrictEqual(greenHoverLines(buildCluster("New.md", null, [])), ["New: no history yet"]);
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
  assert.match(green.text, /^Green: original note/);
  assert.strictEqual(red.color, "red");
  assert.match(red.text, /^Red: history/);
});

test("timeline: every change in time order; « ‹ › » move through them", () => {
  const { changeTimeline, timelineState, timelineMove, timelineCaption } = require("../src/core/graph");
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
  assert.strictEqual(timelineCaption(items, 0), "Essay · Change 1 of 3 · Dec 2, 2026, 8:29:58 PM CST");
  assert.strictEqual(timelineState([], null), null);
});
