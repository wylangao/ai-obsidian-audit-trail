// Plugin settings: defaults and upgrades from older versions.

const DEFAULT_SETTINGS = {
  conversationsFolder: "", // empty = use Copilot's own "defaultSaveFolder"
  mode: "history", // "history" = history notes + ‹ › bar; "inline" = callout in the note
  logFolder: "step-log-history",
  createHistoryForNewNotes: true, // make "<Note> - Steps History" as soon as you create a note
  logReadOnlyNotes: false, // also log notes the agent only read
  maxEntriesPerNote: 50, // inline mode
  maxVersionsPerNote: 60,
  startFolded: true, // inline mode
};

/** Merge saved settings over the defaults and upgrade old values. */
function loadSettings(saved) {
  const s = Object.assign({}, DEFAULT_SETTINGS, saved || {});
  if (s.mode === "separate") s.mode = "history"; // v0.2
  if (s.logFolder === "copilot/step-logs") s.logFolder = DEFAULT_SETTINGS.logFolder; // v0.2
  return s;
}

module.exports = { DEFAULT_SETTINGS, loadSettings };
