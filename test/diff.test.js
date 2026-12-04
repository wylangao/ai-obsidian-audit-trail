const test = require("node:test");
const assert = require("node:assert");
const { diffTokens, changedBlocks, diffStats, blockHtml, renderDiff } = require("../src/core/diff");
const { snapshotPathFor } = require("../src/core/render");

test("diffTokens: keeps shared tokens, marks removed and added", () => {
  const ops = diffTokens(["a", "b", "c"], ["a", "x", "c"]);
  assert.deepStrictEqual(ops.map((o) => o.op + ":" + o.text), ["same:a", "del:b", "add:x", "same:c"]);
  assert.deepStrictEqual(diffTokens([], ["n"]), [{ op: "add", text: "n" }]);
});

test("changedBlocks: only paragraphs that changed, unchanged ones left out", () => {
  const before = "Intro stays.\n\nI beleive in law.\n\nEnd stays.";
  const after = "Intro stays.\n\nI believe in law.\n\nEnd stays.\n\nNew closing line.";
  assert.deepStrictEqual(changedBlocks(before, after), [
    { removed: ["I beleive in law."], added: ["I believe in law."] },
    { removed: [], added: ["", "New closing line."] },
  ]);
  assert.deepStrictEqual(diffStats(before, after), { blocks: 2, removed: 1, added: 4 });
});

test("blockHtml: red for removed words, green for added, and the note's HTML is escaped", () => {
  assert.strictEqual(
    blockHtml({ removed: ["I beleive <b>it</b>"], added: ["I believe <b>it</b>"] }),
    'I <del class="csl-del">beleive</del><ins class="csl-ins">believe</ins> &lt;b&gt;it&lt;/b&gt;'
  );
  // Neighboring removed words merge into one red run.
  assert.strictEqual(blockHtml({ removed: ["a b c d"], added: ["a d"] }), 'a <del class="csl-del">b c</del>d');
});

test("renderDiff: summary, snapshot links, and honest messages when there is nothing to compare", () => {
  const md = renderDiff("old text", "new text", { before: "h/Essay - Snapshots/t - Before", after: "h/Essay - Snapshots/t - After" }).join("\n");
  assert.ok(md.startsWith("## What changed"));
  assert.ok(md.includes("**Snapshots:** [[h/Essay - Snapshots/t - Before|Before (frozen)]] · [[h/Essay - Snapshots/t - After|After]]"));
  assert.ok(md.includes("1 paragraph changed · 1 word removed · 1 word added"));
  assert.ok(md.includes('<div class="csl-diff">\n<p><del class="csl-del">old</del><ins class="csl-ins">new</ins> text</p>\n</div>'));
  assert.ok(!/\n\n<p>/.test(md), "no blank lines inside the HTML block");
  assert.ok(renderDiff(null, "x").join("\n").includes("wasn't captured"));
  assert.ok(renderDiff("same", "same").join("\n").includes("No change to the note's text."));
});

test("a run's snapshots sit next to its change log, with the same time stamp", () => {
  const e = { time: "2026/12/02 19:41:36" };
  assert.strictEqual(snapshotPathFor("Notes/Essay.md", e, "step-log-history", "before"), "step-log-history/Notes/Essay - Snapshots/2026-12-02 194136 - Before.md");
  assert.strictEqual(snapshotPathFor("Notes/Essay.md", e, "step-log-history/", "after"), "step-log-history/Notes/Essay - Snapshots/2026-12-02 194136 - After.md");
});

test("audit: fingerprints verify untouched snapshots and catch edited or missing ones", async () => {
  const { sha256, verifyReceipt, renderAuditTrail, statusText } = require("../src/core/audit");
  assert.strictEqual(await sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const proof = { before: await sha256("old"), after: await sha256("new") };
  assert.deepStrictEqual(await verifyReceipt(proof, { before: "old", after: "new" }), { status: "verified", problems: [] });
  const edited = await verifyReceipt(proof, { before: "changed", after: "new" });
  assert.strictEqual(edited.status, "edited");
  assert.strictEqual(statusText(edited), "⚠ Edited after the receipt: Before snapshot was edited after this receipt");
  assert.strictEqual((await verifyReceipt(proof, { before: null, after: "new" })).status, "missing");
  assert.strictEqual((await verifyReceipt(null, { before: "x", after: "y" })).status, "unproven");

  const md = renderAuditTrail([
    { time: "2026/12/02 15:46:20", notePath: "Law/Essay.md", request: "fix | grammar", receiptPath: "AI Evidence/Law/Essay - Receipts/r.md", removed: 1, added: 2, status: { status: "verified", problems: [] } },
    { time: "2026/12/03 09:00:00", notePath: "Notes.md", request: "", receiptPath: "AI Evidence/Notes - Receipts/s.md", removed: null, added: null, status: { status: "edited", problems: ["x"] } },
  ]);
  assert.ok(md.includes("receipts: 2\nverified: 1\nproblems: 1"));
  assert.ok(md.indexOf("Notes") < md.indexOf("Law/Essay"), "newest first");
  assert.ok(md.includes("[[Law/Essay\\|Essay]] | “fix \\| grammar” | −1 / +2 | [[AI Evidence/Law/Essay - Receipts/r\\|open]] | ✔ Verified |"));
  assert.ok(renderAuditTrail([]).includes("No AI changes recorded yet."));
});
