// Plugin settings: defaults and upgrades from older versions.

const DEFAULT_SETTINGS = {
  conversationsFolder: "", // empty = use Copilot's own "defaultSaveFolder"
  mode: "history", // "history" = history notes + ‹ › bar; "inline" = callout in the note
  logFolder: "AI Evidence", // the audit trail: Steps History, receipts, snapshots, "Audit Trail.md"
  createHistoryForNewNotes: true, // make "<Note> - Steps History" as soon as you create a note
  logReadOnlyNotes: false, // also log notes the agent only read
  maxEntriesPerNote: 50, // inline mode
  maxVersionsPerNote: 60,
  startFolded: true, // inline mode
  highlightAIChanges: true, // GitHub-style diff in the open note (green added, red removed, line numbers)
};

/** Merge saved settings over the defaults and upgrade old values. */
function loadSettings(saved) {
  const s = Object.assign({}, DEFAULT_SETTINGS, saved || {});
  if (s.mode === "separate") s.mode = "history"; // v0.2
  if (s.logFolder === "copilot/step-logs") s.logFolder = DEFAULT_SETTINGS.logFolder; // v0.2
  // v0.10: the folder is now "AI Evidence". Remember the old one so its files can be moved.
  if (s.logFolder === LEGACY_FOLDER) {
    s.logFolder = DEFAULT_SETTINGS.logFolder;
    s.moveFrom = LEGACY_FOLDER;
  }
  return s;
}

const LEGACY_FOLDER = "step-log-history";

module.exports = { DEFAULT_SETTINGS, LEGACY_FOLDER, loadSettings };
