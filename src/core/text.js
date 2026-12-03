// Small text helpers shared by the core modules. No Obsidian APIs.

/** Collapse whitespace and cut to `max` characters with an ellipsis. */
function oneLine(s, max) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/** "Folder/Note.md" -> "Folder/Note" */
function noExt(p) {
  return String(p).replace(/\.md$/i, "");
}

/** Copilot timestamp "2026/12/02 15:46:08" -> epoch ms in local time, or NaN. */
function parseStamp(s) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(String(s || ""));
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

const CENTRAL = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short", // CST in winter, CDT in summer
});

/** epoch ms -> "Dec 2, 2026, 3:46:08 PM CST", or "" if unknown. */
function formatCentral(ms) {
  if (ms == null || Number.isNaN(ms)) return "";
  return CENTRAL.format(new Date(ms));
}

module.exports = { oneLine, noExt, parseStamp, formatCentral };
