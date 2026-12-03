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
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "obsidian" ? obsidianStub : realLoad.call(this, request, ...rest);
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
      workspace: { onLayoutReady() {}, getActiveFile: () => active.file, getLeaf: () => ({ openFile: async (f) => { opened.push(f.path); }, setViewState: async (st) => { opened.push(st); } }), getActiveViewOfType: () => null, getLeavesOfType: () => [], on() {} },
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

  const history = Object.keys(files).filter((k) => k.startsWith("step-log-history/")).sort();
  assert.deepStrictEqual(history, [
    "step-log-history/Essay - Changes/2026-12-02 154620 - Essay.md",
    "step-log-history/Essay - Steps History.md",
    "step-log-history/Essay Notes - Changes/2026-12-02 154830 - Essay Notes.md",
    "step-log-history/Essay Notes - Steps History.md",
  ]);
  const essayHistory = files["step-log-history/Essay - Steps History.md"];
  assert.match(essayHistory, /copilot-runs: 2/);
  assert.ok(essayHistory.indexOf("put the changes in a new note") < essayHistory.indexOf("fix the grammar"), "newest first");
  // Essay.md was edited only by the first run, so only that run has a change log for it…
  assert.strictEqual((essayHistory.match(/Change log:/g) || []).length, 1);
  assert.ok(essayHistory.includes("**Change log:** [[step-log-history/Essay - Changes/2026-12-02 154620 - Essay|open]]"));
  // …and the change log links back to the note and its Steps History.
  const change = files["step-log-history/Essay - Changes/2026-12-02 154620 - Essay.md"];
  assert.ok(change.includes("# Essay: Copilot change"));
  assert.ok(change.includes("**Note:** [[Essay]] · [[step-log-history/Essay - Steps History|Steps History]]"));
  assert.ok(change.includes("1. Read (read): Essay.md\n2. Write (edit): Essay.md"));
  assert.strictEqual(files["Essay.md"], "my draft with typo fixed\n");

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
  assert.ok(!Object.keys(files).some((k) => k.startsWith("step-log-history/")));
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
  assert.match(files["step-log-history/Essay - Steps History.md"], /1\. Read .*\n2\. Write .*\n3\. Edit /);
  // …and the run has ONE change log, updated in place (not a second file).
  const changeLogs = Object.keys(files).filter((k) => k.startsWith("step-log-history/Essay - Changes/"));
  assert.deepStrictEqual(changeLogs, ["step-log-history/Essay - Changes/2026-12-02 193205 - Essay.md"]);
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
  assert.match(files["step-log-history/Drafts/Untitled - Steps History.md"], /# Untitled - Steps History[\s\S]*No Copilot runs on \[\[Drafts\/Untitled\]\] yet/);

  files["Drafts/Renamed Note.md"] = files["Drafts/Untitled.md"];
  delete files["Drafts/Untitled.md"];
  await p.onFileRenamed(new TFile("Drafts/Renamed Note.md"), "Drafts/Untitled.md");
  assert.ok(!("step-log-history/Drafts/Untitled - Steps History.md" in files));
  assert.match(files["step-log-history/Drafts/Renamed Note - Steps History.md"], /# Renamed Note - Steps History[\s\S]*\[\[Drafts\/Renamed Note\]\]/);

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
  assert.ok("step-log-history/A - Steps History.md" in files);
  assert.ok(p.store.fileFor("A.md") in v.disk);

  // "Delete history": the Steps History goes to the trash and versions are removed.
  answer = true;
  p.onFileDeleted(new TFile("A.md"));
  await wait();
  assert.deepStrictEqual(v.trash, ["step-log-history/A - Steps History.md"]);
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
  assert.ok("step-log-history/Essay - Changes/2026-12-02 154620 - Essay.md" in files);

  files["Renamed Note.md"] = files["Essay.md"];
  delete files["Essay.md"];
  await p.onFileRenamed(new TFile("Renamed Note.md"), "Essay.md");
  assert.ok(!Object.keys(files).some((k) => k.startsWith("step-log-history/Essay - ")));
  assert.ok("step-log-history/Renamed Note - Changes/2026-12-02 154620 - Essay.md" in files);
  assert.ok("step-log-history/Renamed Note - Steps History.md" in files);

  p.confirm = async () => true;
  delete files["Renamed Note.md"];
  p.onFileDeleted(new TFile("Renamed Note.md"));
  await new Promise((r) => setTimeout(r, 400));
  assert.deepStrictEqual(v.trash.slice().sort(), ["step-log-history/Renamed Note - Changes", "step-log-history/Renamed Note - Steps History.md"]);
  assert.ok(!Object.keys(files).some((k) => k.startsWith("step-log-history/Renamed Note")));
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
  assert.strictEqual(p.ribbon.title, "Open step graph");
  assert.ok(p.views["csl-step-graph"], "the step graph view is registered");
  assert.match(obsidianStub.icons["copilot-step-log"], /currentColor/);

  // On a note: that note's graph.
  v.active.file = new TFile("Notes/Essay.md");
  await p.ribbon.cb();
  assert.deepStrictEqual(v.opened.pop(), { type: "csl-step-graph", active: true, state: { notePath: "Notes/Essay.md" } });

  // On one of its change logs: the graph of the note it belongs to.
  v.active.file = new TFile("step-log-history/Notes/Essay - Changes/2026-12-02 194136 - Essay.md");
  await p.ribbon.cb();
  assert.strictEqual(v.opened.pop().state.notePath, "Notes/Essay.md");

  // No note open: every note that has history.
  v.active.file = null;
  await p.ribbon.cb();
  assert.strictEqual(v.opened.pop().state.notePath, null);

  // The command still opens (and creates) the Steps History…
  v.active.file = new TFile("Notes/Essay.md");
  await p.commands["open-steps-history"].callback();
  assert.ok("step-log-history/Notes/Essay - Steps History.md" in files);
  assert.strictEqual(v.opened.pop(), "step-log-history/Notes/Essay - Steps History.md");
  // …and the note now shows up in the all-notes graph.
  assert.deepStrictEqual(p.notesWithHistory(), ["Notes/Essay.md"]);
});
