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

/** Copilot timestamp "2026/12/02 19:41:36" -> "2026-12-02 194136", the stamp in receipt and snapshot file names. */
function fileStamp(copilotTime) {
  return String(copilotTime).split("/").join("-").split(":").join("");
}

const pad = (n) => String(n).padStart(2, "0");

/**
 * epoch ms -> "2026-12-02T19:41:36" (local time), the format of an Obsidian
 * Date & time property. "" if unknown.
 */
function isoLocal(ms) {
  if (ms == null || Number.isNaN(ms)) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Copilot timestamp "2026/12/02 19:41:36" -> "2026-12-02T19:41:36" (a Date & time property). */
function isoFromStamp(s) {
  return isoLocal(parseStamp(s));
}

/** Two Date & time properties for the top of a note: when it was created, when the prompt was sent. */
function timeProperties(created, prompted) {
  const out = [];
  if (created) out.push(`created: ${created}`);
  if (prompted) out.push(`prompted: ${prompted}`);
  return out;
}

/** The "created:" property of an existing note's text, or "" (so rewrites keep it). */
function createdOf(text) {
  const m = /^---\r?\n[\s\S]*?^created: *(\S+)[\s\S]*?^---/m.exec(String(text || ""));
  return m ? m[1] : "";
}

module.exports = { oneLine, noExt, parseStamp, fileStamp, formatCentral, isoLocal, isoFromStamp, timeProperties, createdOf };
