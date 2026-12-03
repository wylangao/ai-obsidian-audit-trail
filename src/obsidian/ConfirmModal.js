// A yes/no dialog that returns a Promise<boolean>. Reusable for any question.

const { Modal, Setting } = require("obsidian");

class ConfirmModal extends Modal {
  /**
   * @param {{ title: string, message: string, details?: string[], confirmText?: string, cancelText?: string }} opts
   * @returns {Promise<boolean>} true if the user confirmed
   */
  static ask(app, opts) {
    return new Promise((resolve) => new ConfirmModal(app, opts, resolve).open());
  }

  constructor(app, opts, resolve) {
    super(app);
    this.opts = opts;
    this.resolve = resolve;
    this.answered = false;
  }

  onOpen() {
    const { title, message, details = [], confirmText = "Delete", cancelText = "Keep" } = this.opts;
    this.titleEl.setText(title);
    this.contentEl.createEl("p", { text: message });
    if (details.length) {
      const list = this.contentEl.createEl("ul");
      for (const d of details) list.createEl("li", { text: d });
    }
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(cancelText).onClick(() => this.answer(false)))
      .addButton((b) => {
        b.setButtonText(confirmText).onClick(() => this.answer(true));
        // setDestructive (Obsidian 1.13+) replaces the deprecated setWarning.
        if (typeof b.setDestructive === "function") b.setDestructive();
        else b.setWarning();
      });
  }

  answer(value) {
    this.answered = true;
    this.resolve(value);
    this.close();
  }

  onClose() {
    this.contentEl.empty();
    if (!this.answered) this.resolve(false); // Esc or clicking outside = keep
  }
}

module.exports = { ConfirmModal };
