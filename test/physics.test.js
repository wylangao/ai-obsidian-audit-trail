const test = require("node:test");
const assert = require("node:assert");
const { createSimulation, tick, frame, breathOf, setDragging, settle, DEFAULTS } = require("../src/core/physics");

const CENTER = { x: 400, y: 300 };

/** A green dot with `n` red dots starting bunched on it (like when the graph opens). */
function cluster(id, n, x, y) {
  const nodes = [{ id: `${id}g`, group: id, x, y, anchorX: CENTER.x, anchorY: CENTER.y }];
  const links = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    nodes.push({ id: `${id}r${i}`, group: id, x: x + 30 * Math.cos(a), y: y + 30 * Math.sin(a), anchorX: CENTER.x, anchorY: CENTER.y });
    links.push({ source: `${id}g`, target: `${id}r${i}` });
  }
  return { nodes, links };
}
const star = (n) => {
  const c = cluster(0, n, CENTER.x, CENTER.y);
  return createSimulation(c.nodes, c.links);
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const largestGap = (g, reds) => {
  const angles = reds.map((r) => Math.atan2(r.y - g.y, r.x - g.x)).sort((x, y) => x - y);
  return Math.max(...angles.map((t, i) => (i ? t - angles[i - 1] : t + 2 * Math.PI - angles[angles.length - 1])));
};

test("dots flow out from a bunch and settle evenly around their green dot", () => {
  const sim = star(4);
  const ticks = settle(sim);
  assert.ok(ticks > 100 && ticks < 3000, `settled after ${ticks} ticks`);
  const [g, ...reds] = sim.nodes;
  for (const r of reds) {
    const d = dist(g, r);
    assert.ok(d > 80 && d < 190, `red dot ${d.toFixed(1)} from green`);
  }
  assert.ok(largestGap(g, reds) < Math.PI / 2 + 0.4, `largest gap ${largestGap(g, reds).toFixed(2)} rad`);
  assert.ok(dist(g, CENTER) < 25, `green drifted ${dist(g, CENTER).toFixed(1)} from the center`);
});

test("no compartments: two clusters dropped on top of each other push apart", () => {
  const a = cluster(0, 3, 400, 300);
  const b = cluster(1, 3, 410, 305);
  const sim = createSimulation([...a.nodes, ...b.nodes], [...a.links, ...b.links]);
  settle(sim);
  const ga = sim.nodes[0];
  const gb = sim.nodes[4];
  assert.ok(dist(ga, gb) > 150, `the two green dots ended ${dist(ga, gb).toFixed(0)} apart`);
  // No dot sits on another, even across clusters.
  for (let i = 0; i < sim.nodes.length; i++) {
    for (let j = i + 1; j < sim.nodes.length; j++) assert.ok(dist(sim.nodes[i], sim.nodes[j]) > 25, `dots ${i} and ${j} overlap`);
  }
});

test("dragging: the dot stays under the pointer, its links follow, and the graph stays awake", () => {
  const sim = star(3);
  settle(sim);
  const [g, r0] = sim.nodes;
  setDragging(sim, true);
  r0.fx = r0.x + 200;
  r0.fy = r0.y;
  for (let i = 0; i < 400; i++) assert.ok(tick(sim), "still active while dragging");
  assert.strictEqual(r0.x, r0.fx);
  assert.ok(dist(g, r0) < 200, "the green dot followed the dragged red dot");
  r0.fx = r0.fy = null;
  setDragging(sim, false);
  assert.ok(settle(sim) < 3000, "settles again after the drop");
});

test("breathing: after settling, each cluster keeps slowly expanding and contracting", () => {
  const sim = star(4);
  for (let i = 0; i < 800; i++) frame(sim); // exactly what the view runs each frame
  assert.ok(sim.alpha <= DEFAULTS.alphaMin, "settled first");
  const [g, ...reds] = sim.nodes;
  let min = Infinity;
  let max = 0;
  let maxMove = 0;
  const start = sim.nodes.map((n) => ({ x: n.x, y: n.y }));
  for (let i = 0; i < 700; i++) {
    frame(sim);
    const radius = reds.reduce((s, r) => s + dist(g, r), 0) / reds.length;
    min = Math.min(min, radius);
    max = Math.max(max, radius);
    sim.nodes.forEach((n, k) => (maxMove = Math.max(maxMove, Math.hypot(n.x - start[k].x, n.y - start[k].y))));
  }
  assert.ok(max - min > 10, `cluster should visibly breathe (radius ${min.toFixed(0)}–${max.toFixed(0)})`);
  assert.ok(max - min < 60, `but gently (radius ${min.toFixed(0)}–${max.toFixed(0)})`);
  assert.ok(maxMove > 5, "dots keep moving");
  assert.ok(sim.alpha <= DEFAULTS.alphaMin, "breathing doesn't 'unsettle' the graph (regression: it froze)");
  assert.ok(Math.abs(breathOf(sim, 0)) <= 1);
});

test("clusters breathe out of step with each other", () => {
  const sim = createSimulation([], []);
  sim.t = 100;
  assert.notStrictEqual(breathOf(sim, 0).toFixed(3), breathOf(sim, 1).toFixed(3));
});

test("dots that start bunched glide out smoothly and are never flung far", () => {
  const sim = star(3);
  let farthest = 0;
  for (let i = 0; i < 600; i++) {
    const before = sim.nodes.map((n) => ({ x: n.x, y: n.y }));
    if (!tick(sim)) break;
    // speed cap, plus the small slide that keeps the graph centered
    sim.nodes.forEach((n, k) => assert.ok(Math.hypot(n.x - before[k].x, n.y - before[k].y) <= DEFAULTS.maxSpeed + 2, "moved too far in one tick"));
    const [g, ...reds] = sim.nodes;
    for (const r of reds) farthest = Math.max(farthest, dist(g, r));
  }
  assert.ok(farthest < 220, `a red dot was flung ${farthest.toFixed(0)}px away`);
});

test("dots placed exactly on top of each other still separate", () => {
  const nodes = [
    { id: "a", x: 0, y: 0, anchorX: 0, anchorY: 0 },
    { id: "b", x: 0, y: 0, anchorX: 0, anchorY: 0 },
  ];
  const sim = createSimulation(nodes, []);
  settle(sim);
  assert.ok(dist(nodes[0], nodes[1]) > 20);
  assert.ok(Number.isFinite(nodes[0].x) && Number.isFinite(nodes[1].y));
});
