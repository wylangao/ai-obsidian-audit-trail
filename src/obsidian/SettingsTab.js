// Settings → Copilot Step Log

const { PluginSettingTab, Setting } = require("obsidian");
const { DEFAULT_SETTINGS } = require("../settings");

class StepLogSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    const save = () => this.plugin.saveState();
    containerEl.empty();

    new Setting(containerEl)
      .setName("Where to put the steps")
      .setDesc("History: each Copilot run gets its own note in the history folder, and your note shows a « ‹ › » bar to step through its versions. Inside the note: a folded box at the bottom.")
      .addDropdown((d) => d
        .addOption("history", "History folder + « ‹ › » bar")
        .addOption("inline", "Inside the note")
        .setValue(s.mode)
        .onChange(async (v) => { s.mode = v; await save(); this.plugin.refreshBar(); }));

    this.text("History folder", "Where each note's \"<Note> - Steps History\" is kept.", "logFolder", (v) => v.trim() || DEFAULT_SETTINGS.logFolder);
    this.toggle("Create a Steps History for every new note", "createHistoryForNewNotes");
    this.number("Versions kept per note", "maxVersionsPerNote", 2);
    this.text(
      "Copilot conversations folder",
      `Leave empty to use Copilot's own setting (now: ${this.plugin.paths.conversationsFolder()}).`,
      "conversationsFolder",
      (v) => v
    );
    this.toggle("Also log notes Copilot only read", "logReadOnlyNotes");
    this.toggle("Start folded (inside-the-note mode)", "startFolded");
  }

  text(name, desc, key, clean) {
    new Setting(this.containerEl).setName(name).setDesc(desc)
      .addText((t) => t.setValue(this.plugin.settings[key]).onChange(async (v) => {
        this.plugin.settings[key] = clean(v);
        await this.plugin.saveState();
      }));
  }

  number(name, key, min) {
    new Setting(this.containerEl).setName(name)
      .addText((t) => t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
        const n = parseInt(v, 10);
        if (n >= min) { this.plugin.settings[key] = n; await this.plugin.saveState(); }
      }));
  }

  toggle(name, key) {
    new Setting(this.containerEl).setName(name)
      .addToggle((t) => t.setValue(this.plugin.settings[key]).onChange(async (v) => {
        this.plugin.settings[key] = v;
        await this.plugin.saveState();
      }));
  }
}

module.exports = { StepLogSettingTab };
