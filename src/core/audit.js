// The audit trail: fingerprints that prove a snapshot wasn't edited after its
// receipt was made, and the vault-wide "Audit Trail.md" ledger. No Obsidian APIs.
//
//   AI Evidence/
//     Audit Trail.md                              every receipt in the vault, newest first
//     <Note> - Steps History.md                   every Copilot run on the note
//     <Note> - Receipts/<time> - <Note>.md        one receipt per Copilot change
//     <Note> - Snapshots/<time> - Before.md       the note frozen before the prompt
//     <Note> - Snapshots/<time> - After.md        the note after the run

const { noExt, isoFromStamp, timeProperties } = require("./text");

/** SHA-256 of a text, as 64 hex characters. Uses Web Crypto (Obsidian desktop, mobile and Node). */
async function sha256(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Check a receipt's snapshots against the fingerprints it recorded.
 * @param proof   { before, after } fingerprints from the receipt, or null
 * @param texts   { before, after } the snapshots' current text (null = file missing)
 * @returns { status: "verified" | "edited" | "missing" | "unproven", problems: [string] }
 */
async function verifyReceipt(proof, texts) {
  if (!proof || (!proof.before && !proof.after)) return { status: "unproven", problems: [] };
  const problems = [];
  let missing = false;
  for (const which of ["before", "after"]) {
    if (!proof[which]) continue;
    const name = which === "before" ? "Before" : "After";
    if (texts[which] == null) {
      missing = true;
      problems.push(`${name} snapshot is missing`);
    } else if ((await sha256(texts[which])) !== proof[which]) {
      problems.push(`${name} snapshot was edited after this receipt`);
    }
  }
  if (problems.length) return { status: missing && problems.every((p) => p.endsWith("missing")) ? "missing" : "edited", problems };
  return { status: "verified", problems };
}

/** How each status reads in the graph and the ledger. */
const STATUS_TEXT = {
  verified: "✔ Verified: snapshots match the receipt",
  edited: "⚠ Edited after the receipt",
  missing: "⚠ Snapshot missing",
  unproven: "– No fingerprints (made before v0.10)",
};

/** Short labels for the Audit Trail's Check column. */
const CHECK_LABEL = { verified: "✔ Verified", edited: "⚠ Edited", missing: "⚠ Missing", unproven: "– No fingerprints" };

function statusText(result) {
  if (!result) return "";
  const base = STATUS_TEXT[result.status] || "";
  return result.status === "edited" || result.status === "missing" ? `${base}: ${result.problems.join("; ")}` : base;
}

const cell = (t) => String(t == null ? "" : t).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");

/**
 * The vault-wide ledger: one row per receipt, newest first.
 * @param rows  [{ time, notePath, request, receiptPath, removed, added, status }]
 *              time: Copilot's "YYYY/MM/DD HH:MM:SS"; status: verifyReceipt() result or null
 * @param formatTime  (copilotTime) => display text, e.g. Central Time
 * @param created     the "created" property to keep (first time it was written)
 */
function renderAuditTrail(rows, formatTime = (t) => t, { created = "" } = {}) {
  const sorted = rows.slice().sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : a.notePath < b.notePath ? -1 : 1));
  const counts = { verified: 0, edited: 0, missing: 0, unproven: 0 };
  for (const r of sorted) if (r.status) counts[r.status.status]++;
  const problems = counts.edited + counts.missing;
  const newest = sorted[0];
  const lines = [
    "---",
    // created: when the Audit Trail was first made; prompted: the newest prompt in it
    ...timeProperties(created, newest ? isoFromStamp(newest.requestTime || newest.time) : ""),
    `receipts: ${sorted.length}`,
    `verified: ${counts.verified}`,
    `problems: ${problems}`,
    "tags:",
    "  - ai-evidence",
    "---",
    "",
    "# AI Evidence: Audit Trail",
    "",
    "Every change an AI made to a note in this vault, newest first. Each row links to its receipt: when it happened, what was asked, the steps, what changed, and fingerprints of the note before and after. Written automatically by AI Evidence (Copilot Step Log); it only ever adds receipts.",
    "",
    sorted.length
      ? `**${sorted.length} receipt${sorted.length === 1 ? "" : "s"}** · ✔ ${counts.verified} verified` +
        (problems ? ` · ⚠ ${problems} with a problem` : "") +
        (counts.unproven ? ` · – ${counts.unproven} without fingerprints` : "")
      : "No AI changes recorded yet.",
    "",
  ];
  if (!sorted.length) return lines.join("\n");
  lines.push("| When | Note | Prompt | Words −/+ | Receipt | Check |", "| --- | --- | --- | --- | --- | --- |");
  for (const r of sorted) {
    const words = r.removed == null ? "" : `−${r.removed} / +${r.added}`;
    const check = r.status ? CHECK_LABEL[r.status.status] : "";
    lines.push(
      `| ${cell(formatTime(r.time))} | [[${noExt(r.notePath)}\\|${cell(noExt(r.notePath).split("/").pop())}]] | ${cell(r.request ? `“${r.request}”` : "")} | ${words} | [[${noExt(r.receiptPath)}\\|open]] | ${check} |`
    );
  }
  lines.push("");
  return lines.join("\n");
}

module.exports = { sha256, verifyReceipt, statusText, renderAuditTrail, STATUS_TEXT };
