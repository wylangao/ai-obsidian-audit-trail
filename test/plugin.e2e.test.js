// Runs the BUILT plugin (dist/main.js) against a fake in-memory vault.
// Run `npm run build` first (npm test does not build).

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Module = require("module");

// ---- a tiny stand-in for the "obsidian" module ----
class TFile {
  constructor(p) {
    this.path = p;
    this.extension = p.split(".").pop();
    this.basename = p.split("/").pop().replace(/\.[^.]*$/, "");
  }
}
const obsidianStub = {
  TFile,
  MarkdownView: class {},
  Plugin: class {
    constructor(app, manifest) { this.app = app; this.manifest = manifest; this._data = null; this.commands = {}; }
    async loadData() { return this._data; }
    async saveData(d) { this._data = JSON.parse(JSON.stringify(d)); }
    addSettingTab() {}
    addCommand(c) { this.commands[c.id] = c; }
    addRibbonIcon(icon, title, cb) { this.ribbon = { icon, title, cb }; }
    registerView(type, make) { this.views = { ...(this.views || {}), [type]: make }; }
    registerEvent() {}
    registerEditorExtension(ext) { this.editorExtension = ext; }
  },
  PluginSettingTab: class {},
  ItemView: class {},
  MarkdownRenderer: { render: async () => {} },
  Modal: class {},
  Setting: class {},
  Notice: class {},
  setIcon() {},
  addIcon(id, svg) { obsidianStub.icons[id] = svg; },
  icons: {},
  normalizePath: (p) => p.split("\\").join("/").replace(/\/+$/, ""),
};
// CodeMirror 6 is provided by Obsidian at runtime; the editor highlights aren't drawn in these tests.
const codemirrorStub = {
  StateField: { define: (spec) => ({ spec }) },
  StateEffect: { define: () => ({ of: (v) => v, is: () => false }) },
  Decoration: { none: [], set: () => [], line: () => ({}), mark: () => ({}), widget: () => ({}) },
  EditorView: { decorations: { from: () => ({}) }, editorAttributes: { compute: () => ({}) } },
  WidgetType: class {},
  GutterMarker: class {},
  gutter: () => ({}),
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "obsidian") return obsidianStub;
  if (request === "@codemirror/state" || request === "@codemirror/view") return codemirrorStub;
  return realLoad.call(this, request, ...rest);
};

function fakeVault(files) {
  const folders = new Set();
  const disk = {};
  const trash = [];
  const active = { file: null };
  const opened = [];
  const has = (p) => files[p] !== undefined;
  return {
    files, disk, trash, active, opened,
    app: {
      vault: {
        configDir: ".obsidian",
        getMarkdownFiles: () => Object.keys(files).map((p) => new TFile(p)),
        cachedRead: async (f) => files[f.path],
        read: async (f) => files[f.path],
        getAbstractFileByPath: (p) => {
          if (has(p)) return new TFile(p);
          if (!folders.has(p)) return null;
          const children = Object.keys(files).filter((k) => k.startsWith(p + "/") && !k.slice(p.length + 1).includes("/")).map((k) => new TFile(k));
          return { path: p, folder: true, children };
        },
        process: async (f, fn) => { files[f.path] = fn(files[f.path]); },
        modify: async (f, c) => { files[f.path] = c; },
        create: async (p, c) => { files[p] = c; },
        rename: async (f, p) => {
          if (f.folder) {
            for (const k of Object.keys(files)) {
              if (k.startsWith(f.path + "/")) { files[p + k.slice(f.path.length)] = files[k]; delete files[k]; }
            }
            for (const d of [...folders]) {
              if (d.startsWith(f.path + "/")) { folders.delete(d); folders.add(p + d.slice(f.path.length)); }
            }
            folders.delete(f.path);
            folders.add(p);
          } else {
            files[p] = files[f.path];
            delete files[f.path];
          }
        },
        createFolder: async (p) => { folders.add(p); },
        adapter: {
          exists: async (p) => p in disk || folders.has(p),
          read: async (p) => disk[p],
          write: async (p, c) => { disk[p] = c; },
          mkdir: async (p) => { folders.add(p); },
          remove: async (p) => { delete disk[p]; },
        },
      },
      fileManager: {
        trashFile: async (f) => {
          trash.push(f.path);
          delete files[f.path];
          for (const k of Object.keys(files)) if (k.startsWith(f.path + "/")) delete files[k];
          folders.delete(f.path);
        },
      },
      metadataCache: { getFirstLinkpathDest: () => null },
      workspace: { onLayoutReady() {}, getActiveFile: () => active.file, getLeaf: (kind) => { if (kind === "tab") active.file = null; /* like Obsidian: a new tab becomes the active one */ return { openFile: async (f) => { opened.push(f.path); }, setViewState: async (st) => { opened.push(st); } }; }, getActiveViewOfType: () => null, getLeavesOfType: () => [], on() {} },
      plugins: { plugins: {} },
    },
  };
}

const DIST = path.join(__dirname, "..", "dist", "main.js");
const CONV = "copilot/copilot-conversations/test.md";
const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "conversation.md"), "utf8");
global.window = { setTimeout, clearTimeout };
global.document = { querySelectorAll: () => [] };

async function startPlugin(files, loadedAt) {
  delete require.cache[DIST];
  const Plugin = require(DIST);
  const v = fakeVault(files);
  const p = new Plugin(v.app, { id: "copilot-step-log", dir: ".obsidian/plugins/copilot-step-log" });
  await p.onload();
  p.loadedAt = loadedAt;
  return { p, v };
}

test("a live Copilot run makes a history note and before/after versions, and leaves the note's text alone", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = { "Essay.md": "my draft wih typo\n" };
  const { p, v } = await startPlugin(files, new Date(2026, 11, 2, 15, 40).getTime());
  // The note was opened before the request...
  const realNow = Date.now;
  Date.now = () => new Date(2026, 11, 2, 15, 45).getTime();
  await p.remember(new TFile("Essay.md"));
  Date.now = realNow;
  // ...then Copilot edited it and saved the chat.
  files["Essay.md"] = "my draft with typo fixed\n";
  files["Essay Notes.md"] = "changes\n";
  files[CONV] = fixture;
  await p.processConversation(new TFile(CONV), true);

  const history = Object.keys(files).filter((k) => k.startsWith("AI Evidence/")).sort();
  assert.deepStrictEqual(history, [
    "AI Evidence/Audit Trail.md",
    "AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay.md",
    "AI Evidence/Essay - Snapshots/2026-12-02 154620 - After.md",
    "AI Evidence/Essay - Snapshots/2026-12-02 154620 - Before.md",
    "AI Evidence/Essay - Steps History.md",
    "AI Evidence/Essay Notes - Receipts/2026-12-02 154830 - Essay Notes.md",
    "AI Evidence/Essay Notes - Snapshots/2026-12-02 154830 - After.md",
    "AI Evidence/Essay Notes - Steps History.md",
  ]);
  // The note frozen before the prompt, and after the run, as .md files.
  assert.strictEqual(files["AI Evidence/Essay - Snapshots/2026-12-02 154620 - Before.md"], "my draft wih typo\n");
  assert.strictEqual(files["AI Evidence/Essay - Snapshots/2026-12-02 154620 - After.md"], "my draft with typo fixed\n");
  const essayHistory = files["AI Evidence/Essay - Steps History.md"];
  assert.match(essayHistory, /copilot-runs: 2/);
  assert.ok(essayHistory.indexOf("put the changes in a new note") < essayHistory.indexOf("fix the grammar"), "newest first");
  // Essay.md was edited only by the first run, so only that run has a change log for it…
  assert.strictEqual((essayHistory.match(/Receipt:/g) || []).length, 1);
  assert.ok(essayHistory.includes("**Receipt:** [[AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay|open]]"));
  // …and the change log links back to the note and its Steps History.
  const change = files["AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay.md"];
  assert.ok(change.includes("# Receipt: Essay"));
  assert.ok(change.includes("**Note:** [[Essay]] · [[AI Evidence/Essay - Steps History|Steps History]]"));
  assert.ok(change.includes("1. Read (read): Essay.md\n2. Write (edit): Essay.md"));
  assert.strictEqual(files["Essay.md"], "my draft with typo fixed\n");
  // The change log shows what changed: "wih" removed, "with" and "fixed" added.
  assert.ok(change.includes("## What changed"));
  assert.ok(change.includes("[[AI Evidence/Essay - Snapshots/2026-12-02 154620 - Before|Before (frozen)]]"));
  assert.ok(change.includes('<del class="csl-del">wih</del>'));
  assert.ok(change.includes('<ins class="csl-ins">with</ins>'));
  assert.ok(change.includes("1 paragraph changed · 1 word removed · 2 words added"));
  // The receipt's record: prompt, word counts and the snapshots' fingerprints.
  const { sha256 } = require("../src/core/audit");
  assert.ok(change.includes('prompt: "fix the grammar"') || /prompt: ".+"/.test(change));
  assert.ok(change.includes("words-removed: 1\nwords-added: 2"));
  assert.ok(change.includes(`before-sha256: ${await sha256("my draft wih typo\n")}`));
  assert.ok(change.includes(`after-sha256: ${await sha256("my draft with typo fixed\n")}`));
  assert.ok(change.includes("  - ai-receipt"));
  assert.ok(change.includes("## Proof"));
  // Two Date & time properties: when the receipt was made (AI finished) and when the prompt was sent.
  assert.match(change, /^---\ncreated: 2026-12-02T15:46:20\nprompted: 2026-12-02T15:4\d:\d\d\n/);
  assert.match(essayHistory, /^---\ncreated: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\nprompted: 2026-12-02T15:4\d:\d\d\n/);
  assert.match(files["AI Evidence/Audit Trail.md"], /^---\ncreated: \S+\nprompted: 2026-12-02T15:4\d:\d\d\n/);
  // Opening the note compares it with the text frozen before the AI change (GitHub-style highlights).
  const base = await p.noteDiff.base("Essay.md");
  assert.strictEqual(base.text, "my draft wih typo\n");
  assert.ok(p.editorExtension, "the editor highlight extension is registered");
  // The vault's Audit Trail lists both receipts, verified.
  const trail = files["AI Evidence/Audit Trail.md"];
  assert.ok(trail.includes("receipts: 2\nverified: 2\nproblems: 0"));
  assert.ok(trail.includes("[[AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay\\|open]]"));
  assert.ok(trail.includes("| −1 / +2 |"));

  const versions = JSON.parse(Object.values(v.disk).find((d) => d.includes('"note":"Essay.md"'))).versions;
  assert.deepStrictEqual(versions.map((x) => x.content), ["my draft wih typo\n", "my draft with typo fixed\n"]);

  // Processing the same chat again adds nothing.
  const before = JSON.stringify(files);
  assert.strictEqual(await p.processConversation(new TFile(CONV), true), 0);
  assert.strictEqual(JSON.stringify(files), before);
});

test("continuing an old chat does not log its earlier runs", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = { "Essay.md": "text\n", [CONV]: fixture };
  const { p, v } = await startPlugin(files, new Date(2026, 11, 2, 18, 0).getTime());
  await p.processConversation(new TFile(CONV), true);
  assert.ok(!Object.keys(files).some((k) => k.startsWith("AI Evidence/")));
  assert.deepStrictEqual(Object.keys(v.disk), []);
  assert.strictEqual(files["Essay.md"], "text\n");
});

test("a chat saved mid-run (only Read) is updated when Copilot finishes (Edit)", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const partial = [
    "---", 'sessionId: "s2"', "---", "",
    "**user**: [[Essay]] can you change in red the grammar",
    '<!-- copilot-message {"notes":["Essay.md"]} -->',
    "[Timestamp: 2026/12/02 19:32:05]", "",
    "**ai**: ",
    '<!-- copilot-message {"tools":["Read (read): Essay.md"]} -->',
    "[Timestamp: 2026/12/02 19:32:05]", "",
  ].join("\n");
  const finished = partial
    .replace("**ai**: ", "**ai**: I fixed the grammar in [[Essay]].")
    .replace('"Read (read): Essay.md"]', '"Read (read): Essay.md","Write (edit): Essay.md","Edit (edit): Essay.md"]');

  const files = { "Essay.md": "my new note with eror\n" };
  const { p, v } = await startPlugin(files, new Date(2026, 11, 2, 19, 30).getTime());
  const realNow = Date.now;
  Date.now = () => new Date(2026, 11, 2, 19, 31, 50).getTime(); // you typed the note, then prompted
  await p.remember(new TFile("Essay.md"));
  Date.now = realNow;

  // 1) Copilot saves the chat after its first step: only Read, note unchanged.
  files[CONV] = partial;
  await p.processConversation(new TFile(CONV), true);
  const versionsFile = () => Object.values(v.disk).find((d) => d.includes('"note":"Essay.md"'));
  assert.strictEqual(versionsFile(), undefined, "no versions yet: nothing was edited");

  // 2) Copilot edits the note (twice), then saves the finished chat.
  files["Essay.md"] = "my new note with <span style=\"color:red\">error</span>\n";
  Date.now = () => new Date(2026, 11, 2, 19, 32, 20).getTime();
  await p.remember(new TFile("Essay.md"));
  files["Essay.md"] = "My new note with <span style=\"color:red\">error</span>.\n";
  Date.now = () => new Date(2026, 11, 2, 19, 32, 28).getTime();
  await p.remember(new TFile("Essay.md"));
  Date.now = realNow;
  files[CONV] = finished;
  assert.strictEqual(await p.processConversation(new TFile(CONV), true), 1, "the run is updated, not skipped");

  const versions = JSON.parse(versionsFile()).versions;
  assert.deepStrictEqual(versions.map((x) => x.content), ["my new note with eror\n", files["Essay.md"]]);

  // The Steps History now lists all three steps…
  assert.match(files["AI Evidence/Essay - Steps History.md"], /1\. Read .*\n2\. Write .*\n3\. Edit /);
  // …and the run has ONE change log, updated in place (not a second file).
  const changeLogs = Object.keys(files).filter((k) => k.startsWith("AI Evidence/Essay - Receipts/"));
  assert.deepStrictEqual(changeLogs, ["AI Evidence/Essay - Receipts/2026-12-02 193205 - Essay.md"]);
  assert.match(files[changeLogs[0]], /3\. Edit \(edit\): Essay\.md/);

  // 3) Another save of the same finished chat changes nothing.
  const snapshot = JSON.stringify([files, v.disk]);
  assert.strictEqual(await p.processConversation(new TFile(CONV), true), 0);
  assert.strictEqual(JSON.stringify([files, v.disk]), snapshot);
});

test("a new note gets its own Steps History, which follows it on rename", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = {};
  const { p } = await startPlugin(files, Date.now());
  files["Drafts/Untitled.md"] = "";
  await p.onFileCreated(new TFile("Drafts/Untitled.md"));
  assert.match(files["AI Evidence/Drafts/Untitled - Steps History.md"], /# Untitled - Steps History[\s\S]*No Copilot runs on \[\[Drafts\/Untitled\]\] yet/);

  files["Drafts/Renamed Note.md"] = files["Drafts/Untitled.md"];
  delete files["Drafts/Untitled.md"];
  await p.onFileRenamed(new TFile("Drafts/Renamed Note.md"), "Drafts/Untitled.md");
  assert.ok(!("AI Evidence/Drafts/Untitled - Steps History.md" in files));
  assert.match(files["AI Evidence/Drafts/Renamed Note - Steps History.md"], /# Renamed Note - Steps History[\s\S]*\[\[Drafts\/Renamed Note\]\]/);

  // Chats and history notes never get their own Steps History.
  files[CONV] = "x";
  await p.onFileCreated(new TFile(CONV));
  assert.ok(!Object.keys(files).some((k) => k.includes("test - Steps History")));
});

test("deleting a note asks before deleting its Steps History", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = {};
  const { p, v } = await startPlugin(files, Date.now());
  const questions = [];
  let answer = false;
  p.confirm = async (q) => { questions.push(q); return answer; };
  const wait = () => new Promise((r) => setTimeout(r, 400)); // past the batching window

  for (const n of ["A.md", "B.md", "C.md"]) {
    files[n] = "text";
    await p.onFileCreated(new TFile(n));
  }
  await v.app.vault.adapter.write(p.store.fileFor("A.md"), JSON.stringify({ note: "A.md", versions: [{ content: "x" }] }));

  // "Keep history": nothing is deleted.
  delete files["A.md"];
  p.onFileDeleted(new TFile("A.md"));
  await wait();
  assert.strictEqual(questions.length, 1);
  assert.match(questions[0].message, /^Are you sure you want to delete the note's history\? “A” was deleted/);
  assert.ok("AI Evidence/A - Steps History.md" in files);
  assert.ok(p.store.fileFor("A.md") in v.disk);

  // "Delete history": the Steps History goes to the trash and versions are removed.
  answer = true;
  p.onFileDeleted(new TFile("A.md"));
  await wait();
  assert.deepStrictEqual(v.trash, ["AI Evidence/A - Steps History.md"]);
  assert.ok(!(p.store.fileFor("A.md") in v.disk));

  // Deleting two notes at once (a folder) asks one question.
  delete files["B.md"]; delete files["C.md"];
  p.onFileDeleted(new TFile("B.md"));
  p.onFileDeleted(new TFile("C.md"));
  await wait();
  assert.strictEqual(questions.length, 3);
  assert.strictEqual(questions[2].title, "Delete the history of 2 notes?");
  assert.deepStrictEqual(questions[2].details, ["B", "C"]);

  // Notes without a Steps History aren't asked about.
  p.onFileDeleted(new TFile("Never had one.md"));
  await wait();
  assert.strictEqual(questions.length, 3);
});

test("the Changes folder moves with a renamed note and goes to the trash with its history", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = { "Essay.md": "draft\n" };
  const { p, v } = await startPlugin(files, new Date(2026, 11, 2, 15, 40).getTime());
  files[CONV] = fixture;
  await p.processConversation(new TFile(CONV), true);
  assert.ok("AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay.md" in files);

  files["Renamed Note.md"] = files["Essay.md"];
  delete files["Essay.md"];
  await p.onFileRenamed(new TFile("Renamed Note.md"), "Essay.md");
  assert.ok(!Object.keys(files).some((k) => k.startsWith("AI Evidence/Essay - ")));
  assert.ok("AI Evidence/Renamed Note - Receipts/2026-12-02 154620 - Essay.md" in files);
  assert.ok("AI Evidence/Renamed Note - Steps History.md" in files);
  assert.ok("AI Evidence/Renamed Note - Snapshots/2026-12-02 154620 - After.md" in files, "snapshots move too");

  p.confirm = async () => true;
  delete files["Renamed Note.md"];
  p.onFileDeleted(new TFile("Renamed Note.md"));
  await new Promise((r) => setTimeout(r, 400));
  assert.deepStrictEqual(v.trash.slice().sort(), ["AI Evidence/Renamed Note - Receipts", "AI Evidence/Renamed Note - Snapshots", "AI Evidence/Renamed Note - Steps History.md"]);
  assert.ok(!Object.keys(files).some((k) => k.startsWith("AI Evidence/Renamed Note")));
});

test("the chats folder comes from Copilot's saved settings, read without private APIs", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  delete require.cache[DIST];
  const Plugin = require(DIST);
  const v = fakeVault({});
  await v.app.vault.adapter.write(".obsidian/plugins/copilot/data.json", JSON.stringify({ defaultSaveFolder: "AI/chats" }));
  const p = new Plugin(v.app, { id: "copilot-step-log", dir: ".obsidian/plugins/copilot-step-log" });
  await p.onload();
  assert.strictEqual(p.paths.conversationsFolder(), "AI/chats");
  assert.ok(p.paths.isConversation(new TFile("AI/chats/x.md")));
  p.settings.conversationsFolder = "Mine";
  assert.strictEqual(p.paths.conversationsFolder(), "Mine"); // your own setting wins
  // Missing or broken file -> default folder.
  await v.app.vault.adapter.write(".obsidian/plugins/copilot/data.json", "not json");
  p.settings.conversationsFolder = "";
  await p.paths.loadCopilotFolder();
  assert.strictEqual(p.paths.conversationsFolder(), "copilot/copilot-conversations");
});

test("the ribbon logo opens the step graph for the current note; the command opens the Steps History", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = { "Notes/Essay.md": "text" };
  const { p, v } = await startPlugin(files, Date.now());
  assert.strictEqual(p.ribbon.icon, "copilot-step-log");
  assert.strictEqual(p.ribbon.title, "Open AI Evidence");
  assert.ok(p.views["csl-step-graph"], "the step graph view is registered");
  assert.match(obsidianStub.icons["copilot-step-log"], /currentColor/);

  // On a note: that note's graph.
  v.active.file = new TFile("Notes/Essay.md");
  await p.ribbon.cb();
  assert.deepStrictEqual(v.opened.pop(), { type: "csl-step-graph", active: true, state: { notePath: "Notes/Essay.md" } });

  // On one of its change logs: the graph of the note it belongs to.
  v.active.file = new TFile("AI Evidence/Notes/Essay - Receipts/2026-12-02 194136 - Essay.md");
  await p.ribbon.cb();
  assert.strictEqual(v.opened.pop().state.notePath, "Notes/Essay.md");

  // No note open: every note that has history.
  v.active.file = null;
  await p.ribbon.cb();
  assert.strictEqual(v.opened.pop().state.notePath, null);

  // The command still opens (and creates) the Steps History…
  v.active.file = new TFile("Notes/Essay.md");
  await p.commands["open-steps-history"].callback();
  assert.ok("AI Evidence/Notes/Essay - Steps History.md" in files);
  assert.strictEqual(v.opened.pop(), "AI Evidence/Notes/Essay - Steps History.md");
  // …and the note shows up in the all-notes graph (its Steps History doesn't).
  assert.ok(p.trackableNotes().includes("Notes/Essay.md"));
  assert.ok(!p.trackableNotes().some((n) => n.startsWith("AI Evidence/")));
});

test("verify: a snapshot edited after its receipt is flagged in the Audit Trail", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = { "Essay.md": "my draft wih typo\n" };
  const { p } = await startPlugin(files, new Date(2026, 11, 2, 15, 40).getTime());
  const realNow = Date.now;
  Date.now = () => new Date(2026, 11, 2, 15, 45).getTime();
  await p.remember(new TFile("Essay.md"));
  Date.now = realNow;
  files["Essay.md"] = "my draft with typo fixed\n";
  files[CONV] = fixture;
  await p.processConversation(new TFile(CONV), true);

  let rows = await p.verifyReceipts();
  assert.deepStrictEqual(rows.map((r) => r.status.status), ["verified"]);
  // Someone rewrites the frozen Before snapshot...
  files["AI Evidence/Essay - Snapshots/2026-12-02 154620 - Before.md"] = "my perfect draft\n";
  rows = await p.verifyReceipts();
  assert.strictEqual(rows[0].status.status, "edited");
  assert.deepStrictEqual(rows[0].status.problems, ["Before snapshot was edited after this receipt"]);
  const trail = files["AI Evidence/Audit Trail.md"];
  assert.ok(trail.includes("problems: 1"));
  assert.ok(trail.includes("| ⚠ Edited |"));
  // ...and processing the chat again doesn't re-fingerprint the edited Before.
  await p.processConversation(new TFile(CONV), true);
  rows = await p.verifyReceipts();
  assert.strictEqual(rows[0].status.status, "edited");
});

test("upgrading: step-log-history moves to AI Evidence and Changes folders become Receipts", { skip: !fs.existsSync(DIST) && "run npm run build first" }, async () => {
  const files = {
    "Essay.md": "draft\n",
    "step-log-history/Essay - Steps History.md": "old",
    "step-log-history/Essay - Changes/2026-12-02 154620 - Essay.md": "old change",
  };
  delete require.cache[DIST];
  const Plugin = require(DIST);
  const v = fakeVault(files);
  await v.app.vault.createFolder("step-log-history");
  await v.app.vault.createFolder("step-log-history/Essay - Changes");
  const p = new Plugin(v.app, { id: "copilot-step-log", dir: ".obsidian/plugins/copilot-step-log" });
  p.loadData = async () => ({ settings: { logFolder: "step-log-history" }, entries: {} });
  await p.onload();
  assert.strictEqual(p.settings.logFolder, "AI Evidence");
  await p.moveOldEvidence();
  assert.ok(!Object.keys(files).some((k) => k.startsWith("step-log-history/")), "nothing left in the old folder");
  assert.ok("AI Evidence/Essay - Steps History.md" in files);
  assert.ok("AI Evidence/Essay - Receipts/2026-12-02 154620 - Essay.md" in files);
  assert.strictEqual(p.settings.moveFrom, undefined, "moved once");
});
