// The plugin's logo: two footprints with toes (every step the agent takes)
// between ‹ and › (step back and forth through versions), inside a circle.
//
// Standardized to Obsidian's built-in (Lucide) icons: a 24-unit grid, line
// width 2, outer circle radius 10 — the same size and weight as the "clock"
// icon — scaled to Obsidian's 100x100 icon box. Uses currentColor so it
// matches light and dark themes.

const ICON_ID = "copilot-step-log";

/** Toe positions relative to the sole's center: [dx, dy, radius], big toe first. */
const TOES = [
  [-0.95, -2.95, 0.55],
  [-0.05, -3.35, 0.45],
  [0.75, -3.1, 0.38],
  [1.35, -2.55, 0.33],
];

/** One filled footprint: sole, heel and four toes. `mirror` = left foot. */
function footprint(x, y, mirror) {
  const m = mirror ? -1 : 1;
  const r = (n) => Number(n.toFixed(2));
  return [
    `<ellipse cx="${x}" cy="${y}" rx="1.25" ry="1.75"/>`,
    `<circle cx="${x}" cy="${r(y + 3.05)}" r="0.95"/>`,
    ...TOES.map(([dx, dy, rad]) => `<circle cx="${r(x + m * dx)}" cy="${r(y + dy)}" r="${rad}"/>`),
  ].join("");
}

const ICON_SVG = [
  '<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">',
  '<circle cx="12" cy="12" r="10"/>',
  '<path d="M7.2 9.5 5.2 12l2 2.5"/>', // ‹
  '<path d="M16.8 9.5 18.8 12l-2 2.5"/>', // ›
  `<g fill="currentColor" stroke="none">${footprint(10.3, 10.6, true)}${footprint(13.7, 12.4, false)}</g>`,
  "</g>",
].join("");

module.exports = { ICON_ID, ICON_SVG };
