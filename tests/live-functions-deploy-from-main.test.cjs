"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { plan, parseIndex } = require("../scripts/plan-live-functions.cjs");

const root = path.resolve(__dirname, "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8");
const workflow = read(".github/workflows/deploy-functions-from-main.yml");

function fixture(indexSource) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-fn-"));
  const fn = path.join(dir, "backend/functions");
  fs.mkdirSync(fn, { recursive: true });
  fs.writeFileSync(path.join(fn, "index.js"), indexSource);
  fs.writeFileSync(path.join(fn, "alpha.js"), 'const core = require("./alpha-core.cjs"); exports.a = core.a; exports.b = core.b;\n');
  fs.writeFileSync(path.join(fn, "alpha-core.cjs"), 'require("./shared.cjs"); exports.a = 1; exports.b = 2;\n');
  fs.writeFileSync(path.join(fn, "shared.cjs"), "module.exports = {};\n");
  fs.writeFileSync(path.join(fn, "beta.js"), "exports.c = 3;\n");
  return dir;
}

const INDEX = [
  'const alias = require("./beta");',
  'exports.alphaA = require("./alpha").a;',
  'exports.alphaB = require("./alpha").b;',
  "exports.betaC = alias.c;",
  "exports.inlineThing = onRequest(async () => {});",
  ""
].join("\n");

test("a changed shared file deploys every function that loads it, in index.js order", () => {
  const dir = fixture(INDEX);
  const result = plan({ root: dir, changed: ["backend/functions/shared.cjs", "docs/x.md"], baseIndexSource: INDEX });
  assert.deepEqual(result.deploy, ["alphaA", "alphaB"]);
  assert.deepEqual(result.manual, []);
  assert.deepEqual(result.inlineFunctions, ["inlineThing"]);
});

test("only the function whose module changed is deployed", () => {
  const dir = fixture(INDEX);
  assert.deepEqual(plan({ root: dir, changed: ["backend/functions/beta.js"], baseIndexSource: INDEX }).deploy, ["betaC"]);
});

test("staging copies and files outside backend/functions deploy nothing", () => {
  const dir = fixture(INDEX);
  const result = plan({ root: dir, changed: ["backend/functions-staging/alpha.js", "README.md"], baseIndexSource: INDEX });
  assert.deepEqual(result, { ...result, deploy: [], manual: [] });
});

test("a new or re-pointed export line deploys that function; CRLF files compare equal", () => {
  const dir = fixture(INDEX.replace("alias.c", 'require("./alpha").a'));
  const result = plan({ root: dir, changed: ["backend/functions/index.js"], baseIndexSource: INDEX.replace(/\n/g, "\r\n") });
  assert.deepEqual(result.deploy, ["betaC"]);
  assert.deepEqual(result.manual, []);
});

test("inline edits, dependency changes and removed exports are left to the owner, never guessed", () => {
  const edited = INDEX.replace("async () => {}", "async () => { return 1; }");
  const inline = plan({ root: fixture(edited), changed: ["backend/functions/index.js"], baseIndexSource: INDEX });
  assert.deepEqual(inline.deploy, []);
  assert.match(inline.manual.join(" "), /outside simple export lines/);

  const deps = plan({ root: fixture(INDEX), changed: ["backend/functions/package-lock.json"], baseIndexSource: INDEX });
  assert.match(deps.manual.join(" "), /dependency changes/);

  const removed = plan({ root: fixture(INDEX.replace('exports.alphaB = require("./alpha").b;\n', "")), changed: ["backend/functions/index.js"], baseIndexSource: INDEX });
  assert.match(removed.manual.join(" "), /alphaB.*removed/);

  const noBase = plan({ root: fixture(INDEX), changed: ["backend/functions/index.js"], baseIndexSource: null });
  assert.match(noBase.manual.join(" "), /not available to compare/);
});

test("the real index.js parses and maps the multiplayer function to its core files", () => {
  const { entries } = parseIndex(read("backend/functions/index.js"));
  assert.ok(entries.length > 20);
  const real = plan({ root, changed: ["backend/functions/multiplayer-games-core.cjs"], baseIndexSource: read("backend/functions/index.js") });
  assert.ok(real.deploy.includes("multiplayerGameAction"));
  assert.deepEqual(real.manual, []);
});

test("the deploy workflow only ever deploys main, one function at a time", () => {
  assert.match(workflow, /on:\s*\n\s{2}push:\s*\n\s{4}branches: \[main\]/);
  assert.doesNotMatch(workflow, /^\s{2}pull_request/m);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /github\.event_name == 'push' \|\| github\.actor == 'simchacohen1'/);
  assert.match(workflow, /group: firebase-production-functions\s*\n\s*cancel-in-progress: false/);
  assert.match(workflow, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(workflow, /firebase deploy --only "functions:\$name" --project=b3-games/);
  assert.doesNotMatch(workflow, /firebase deploy --only functions(?:\s|$|")/);
  assert.doesNotMatch(workflow, /FIREBASE_TOKEN|firebase login|secrets\./);
  assert.match(workflow, /done < deploy\.txt/);
  // The CLI logs in with a credentials file; the generated entry hides it from the function code,
  // because firebase-admin cannot read that file type when the module loads.
  assert.match(workflow, /create_credentials_file: true/);
  assert.match(workflow, /delete process.env.GOOGLE_APPLICATION_CREDENTIALS/);
  assert.doesNotMatch(workflow, /token_format/);
  assert.doesNotMatch(workflow, /GOOGLE_OAUTH_ACCESS_TOKEN/);
  assert.match(workflow, /set -euo pipefail/);
});

test("AGENTS.md and CLAUDE.md state the rule, and a docs page explains the one-time setup", () => {
  for (const file of ["AGENTS.md", "CLAUDE.md"]) {
    const text = read(file).replace(/\r\n/g, "\n");
    assert.match(text, /Live Cloud Functions/);
    assert.match(text, /deploy-functions-from-main\.yml/);
    assert.match(text, /never(?:\*\*)? run a live function deploy/i);
  }
  assert.match(read("AGENTS.md"), /only from `main`/);
  assert.match(read("docs/LIVE-FUNCTIONS-DEPLOY.md"), /LIVE_FUNCTIONS_WIF_PROVIDER/);
});
