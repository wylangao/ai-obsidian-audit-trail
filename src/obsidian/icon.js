// The plugin's logo: a magnifying glass (look into the evidence of what the
// AI did) inside a circle.
//
// Standardized to Obsidian's built-in (Lucide) icons: a 24-unit grid, line
// width 2, outer circle radius 10 — the same size and weight as the "clock"
// icon — scaled to Obsidian's 100x100 icon box. Uses currentColor so it
// matches light and dark themes.

const ICON_ID = "copilot-step-log";

const ICON_SVG = [
  '<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">',
  '<circle cx="12" cy="12" r="10"/>', // the outer circle
  '<circle cx="11" cy="11" r="3.6"/>', // the lens
  '<path d="m13.6 13.6 2.6 2.6"/>', // the handle
  "</g>",
].join("");

module.exports = { ICON_ID, ICON_SVG };
