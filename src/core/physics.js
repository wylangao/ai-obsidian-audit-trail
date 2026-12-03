// The step graph's physics, modeled on d3-force (https://d3js.org/d3-force,
// ISC license), the force model behind most graph views, including the feel
// of Obsidian's graph. One graph, no compartments: every dot pushes every
// other dot, and one center force holds the whole graph together, so clusters
// can drift into each other and nudge each other aside.
//
// The same four forces Obsidian's graph settings expose:
//   Center force  – keeps the graph in the middle      (d3 forceCenter + a weak forceX/forceY)
//   Repel force   – pushes dots apart                              (d3 forceManyBody)
//   Link force    – how stiff the links are                        (d3 forceLink)
//   Link distance – how long the links want to be                 (d3 forceLink)
// plus d3's friction (velocity decay) and cooling (alpha). While a dot is
// dragged, the graph stays awake (alphaTarget). Once settled, the graph
// "breathes": each cluster slowly expands and contracts.
// No Obsidian APIs and no DOM, so it is unit tested.

const DEFAULTS = {
  centerForce: 0.02, // weak pull on each dot, so separate clusters don't wander off
  centerShift: 0.5, // d3 forceCenter: slides the whole graph back to the middle without bending it
  repelForce: 900,
  linkForce: 1,
  linkDistance: 110,
  velocityDecay: 0.4, // d3-force default: velocity lost per tick
  alphaMin: 0.001, // d3-force default: below this the graph is settled
  alphaDecay: 1 - Math.pow(0.001, 1 / 300), // d3-force default: settles in ~300 ticks
  dragAlphaTarget: 0.3, // d3's usual value while dragging: keeps the graph awake
  maxSpeed: 12, // per tick, so bunched dots glide out instead of flying off
};

const BREATH = {
  alpha: 0.06, // forces stay gently on while breathing, so the shape holds
  depth: 0.12, // links grow and shrink by ±12% on each breath
  speed: 0.02, // radians per frame: one breath ≈ 5 seconds at 60 fps
};

/**
 * @param nodes  [{ id, x, y, anchorX?, anchorY?, group? }] (positions are
 *               modified in place). `anchor` is where the center force pulls;
 *               `group` (the cluster) only sets the rhythm of its breathing.
 * @param links  [{ source: id, target: id }]
 */
function createSimulation(nodes, links, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    n.vx = n.vx || 0;
    n.vy = n.vy || 0;
  }
  const resolved = links.map((l) => ({ source: byId.get(l.source), target: byId.get(l.target) })).filter((l) => l.source && l.target);
  const degree = new Map();
  for (const l of resolved) {
    degree.set(l.source, (degree.get(l.source) || 0) + 1);
    degree.set(l.target, (degree.get(l.target) || 0) + 1);
  }
  // d3-force link defaults: weaker links on busy dots, and the busier end moves less.
  for (const l of resolved) {
    const ds = degree.get(l.source);
    const dt = degree.get(l.target);
    l.strength = 1 / Math.min(ds, dt);
    l.bias = ds / (ds + dt);
    l.scale = 1; // breathing stretches this
  }
  return { nodes, links: resolved, degree, opts, alpha: 1, alphaTarget: 0, t: 0 };
}

/** d3 forceCenter: shift every free dot so the graph's average sits on the anchor. */
function centerGraph(nodes, strength) {
  let mx = 0;
  let my = 0;
  let ax = 0;
  let ay = 0;
  let n = 0;
  for (const p of nodes) {
    if (p.anchorX == null) continue;
    mx += p.x;
    my += p.y;
    ax += p.anchorX;
    ay += p.anchorY;
    n++;
  }
  if (!n) return;
  const dx = ((mx - ax) / n) * strength;
  const dy = ((my - ay) / n) * strength;
  for (const p of nodes) {
    if (p.anchorX == null || p.fx != null) continue;
    p.x -= dx;
    p.y -= dy;
  }
}

/** A tiny deterministic nudge for dots exactly on top of each other. */
function jiggle(i) {
  return ((i * 7919) % 13) / 13 - 0.5 || 0.1;
}

/** Advance one tick (d3-force order: cool, apply forces, move). Returns true while still active. */
function tick(sim) {
  const { nodes, links, opts } = sim;
  sim.alpha += (sim.alphaTarget - sim.alpha) * opts.alphaDecay;
  const a = sim.alpha;

  // Link force (d3 forceLink): springs toward linkDistance, using where the
  // dots are about to be (position + velocity).
  links.forEach((l, i) => {
    const s = l.source;
    const t = l.target;
    let x = t.x + t.vx - s.x - s.vx || jiggle(i);
    let y = t.y + t.vy - s.y - s.vy || jiggle(i + 1);
    let len = Math.sqrt(x * x + y * y);
    len = ((len - opts.linkDistance * l.scale) / len) * a * l.strength * opts.linkForce;
    x *= len;
    y *= len;
    t.vx -= x * l.bias;
    t.vy -= y * l.bias;
    s.vx += x * (1 - l.bias);
    s.vy += y * (1 - l.bias);
  });

  // Repel force (d3 forceManyBody, exact pairs): every dot pushes every other,
  // across clusters too.
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const p = nodes[i];
      const q = nodes[j];
      let x = q.x - p.x;
      let y = q.y - p.y;
      let l2 = x * x + y * y;
      if (l2 < 1) {
        x = x || jiggle(i);
        y = y || jiggle(j);
        l2 = Math.max(x * x + y * y, 1);
      }
      const w = (opts.repelForce * a) / l2;
      p.vx -= x * w;
      p.vy -= y * w;
      q.vx += x * w;
      q.vy += y * w;
    }
  }

  // Center: slide the whole graph so its average position stays in the middle
  // (d3 forceCenter: moves everything together, so shapes don't bend) ...
  if (!nodes.some((p) => p.fx != null)) centerGraph(nodes, opts.centerShift); // not while dragging

  // ... plus a weak pull on each dot (d3 forceX/forceY), then move.
  for (const n of nodes) {
    if (n.fx != null) {
      // being dragged: stays under the pointer
      n.x = n.fx;
      n.y = n.fy;
      n.vx = 0;
      n.vy = 0;
      continue;
    }
    if (n.anchorX != null) {
      n.vx += (n.anchorX - n.x) * opts.centerForce * a;
      n.vy += (n.anchorY - n.y) * opts.centerForce * a;
    }
    n.vx *= 1 - opts.velocityDecay;
    n.vy *= 1 - opts.velocityDecay;
    const speed = Math.hypot(n.vx, n.vy);
    if (speed > opts.maxSpeed) {
      n.vx *= opts.maxSpeed / speed;
      n.vy *= opts.maxSpeed / speed;
    }
    n.x += n.vx;
    n.y += n.vy;
  }

  return sim.alpha > opts.alphaMin || sim.alphaTarget > 0;
}

/**
 * Breathe: each cluster's links slowly lengthen and shorten, so the cluster
 * expands and contracts. Clusters breathe out of step with each other.
 * Returns the current breath (-1 … 1) of each group, for drawing.
 */
function breathe(sim, options = {}) {
  const b = { ...BREATH, ...options };
  sim.t += 1;
  const phaseOf = (group) => (group || 0) * 2.1;
  for (const l of sim.links) l.scale = 1 + b.depth * Math.sin(sim.t * b.speed + phaseOf(l.source.group));
  // Run the forces gently for this tick, then put alpha back: leaving it raised
  // would make the next frame look "unsettled" and stop the breathing.
  const settled = sim.alpha;
  const target = sim.alphaTarget;
  sim.alpha = b.alpha;
  sim.alphaTarget = b.alpha;
  tick(sim);
  sim.alpha = settled;
  sim.alphaTarget = target;
}

/** How far into its breath a cluster is (-1 … 1), for pulsing the dots. */
function breathOf(sim, group, options = {}) {
  const b = { ...BREATH, ...options };
  return Math.sin(sim.t * b.speed + (group || 0) * 2.1);
}

/**
 * One animation frame: the physics while the graph is active (just opened,
 * or a dot is being dragged), then breathing. The view calls exactly this.
 */
function frame(sim) {
  if (sim.alphaTarget > 0 || sim.alpha > sim.opts.alphaMin) {
    for (const l of sim.links) l.scale = 1;
    tick(sim);
  } else breathe(sim);
}

/** Dragging started (d3: alphaTarget(0.3).restart()) or stopped (alphaTarget(0)). */
function setDragging(sim, dragging) {
  sim.alphaTarget = dragging ? sim.opts.dragAlphaTarget : 0;
  if (dragging) sim.alpha = Math.max(sim.alpha, sim.opts.dragAlphaTarget);
}

/** Wake the simulation up again. */
function reheat(sim, alpha = 0.3) {
  sim.alpha = Math.max(sim.alpha, alpha);
}

/** Run until settled (or maxTicks). Returns the number of ticks. */
function settle(sim, maxTicks = 3000) {
  let n = 0;
  while (n < maxTicks && tick(sim)) n++;
  return n;
}

module.exports = { DEFAULTS, BREATH, createSimulation, tick, breathe, breathOf, frame, setDragging, reheat, settle };
