// Which files are which, and finding notes by the paths Copilot reports.

const { TFile, normalizePath } = require("obsidian");
const { noExt } = require("../core/text");

const COPILOT_DEFAULT_FOLDER = "copilot/copilot-conversations";

class VaultPaths {
  /** @param {() => object} getSettings */
  constructor(app, getSettings) {
    this.app = app;
    this.getSettings = getSettings;
    this.copilotFolder = null; // read from Copilot's saved settings by loadCopilotFolder()
  }

  /**
   * Read Copilot's "defaultSaveFolder" from its saved settings file
   * (<config folder>/plugins/copilot/data.json). Uses only public APIs; if the
   * file is missing or unreadable, the default folder is used.
   */
  async loadCopilotFolder() {
    const file = normalizePath(`${this.app.vault.configDir}/plugins/copilot/data.json`);
    try {
      if (await this.app.vault.adapter.exists(file)) {
        const folder = JSON.parse(await this.app.vault.adapter.read(file)).defaultSaveFolder;
        this.copilotFolder = typeof folder === "string" && folder.trim() ? folder.trim() : null;
      }
    } catch (e) {
      this.copilotFolder = null;
    }
  }

  /** The plugin setting if set, otherwise Copilot's own "defaultSaveFolder". */
  conversationsFolder() {
    const own = this.getSettings().conversationsFolder.trim();
    return normalizePath(own || this.copilotFolder || COPILOT_DEFAULT_FOLDER);
  }

  historyFolder() {
    return normalizePath(this.getSettings().logFolder);
  }

  isConversation(file) {
    return file.extension === "md" && file.path.startsWith(this.conversationsFolder() + "/");
  }

  isHistoryNote(file) {
    return file.path.startsWith(this.historyFolder() + "/");
  }

  /** A normal note: not a Copilot chat and not one of our history notes. */
  isTrackable(file) {
    return file instanceof TFile && file.extension === "md" && !this.isConversation(file) && !this.isHistoryNote(file);
  }

  /** Find a note from a path Copilot reported (full path first, then by name). */
  resolve(target) {
    const direct = this.app.vault.getAbstractFileByPath(normalizePath(target));
    if (direct instanceof TFile) return direct;
    return this.app.metadataCache.getFirstLinkpathDest(noExt(target), "") || null;
  }

  /** True if any of the entry's targets is this file. */
  entryTouches(entry, file) {
    return this.entryTouchesPath(entry, file.path);
  }

  /** True if any of the entry's targets is the note at this path. */
  entryTouchesPath(entry, notePath) {
    return entry.targets.some((t) => this.resolve(t)?.path === notePath);
  }

  async ensureFolder(path) {
    let cur = "";
    for (const part of normalizePath(path).split("/")) {
      cur = cur ? `${cur}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(cur)) await this.app.vault.createFolder(cur);
    }
  }
}

module.exports = { VaultPaths };
