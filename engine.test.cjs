const test = require("node:test");
const assert = require("node:assert/strict");
const { analyze } = require("./dist/engine");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
test("alias, re-export, cycle, dynamic import and unrelated file", () => {
  const a = new Map(
    Object.entries({
      "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
      "src/a.ts": "import './b'",
      "src/b.ts": "export * from '@/a'",
      "b.spec.ts": "\nimport('./src/b')",
      "other.js": "",
    }),
  );
  const r = analyze(a, new Map(a).set("src/a.ts", ""));
  assert.deepEqual(r.tests, ["b.spec.ts"]);
  assert.equal(r.impacts.length, 2);
  assert.deepEqual(
    r.impacts[1].path.map((e) => e.line),
    [1, 2],
  );
  assert.equal(r.impacts[1].snapshot, "head");
});
test("added dependency via require", () => {
  const a = new Map([["caller.js", "require('./util')"]]);
  assert.equal(
    analyze(a, new Map(a).set("util.js", "")).impacts[0].file,
    "caller.js",
  );
});
test("committed deletion still reaches tests", (t) => {
  const cwd = fs.mkdtempSync(
    require("node:path").join(
      process.env.PRLENS_TMP || require("node:os").tmpdir(),
      "git-",
    ),
  );
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q");
  const commit = () =>
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "fixture",
    );
  fs.writeFileSync(cwd + "/a.ts", "export {}");
  fs.writeFileSync(cwd + "/a.test.ts", "import './a'");
  fs.writeFileSync(cwd + "/b.ts", "import './c'");
  fs.writeFileSync(cwd + "/c.ts", "import './b'");
  git("add", ".");
  commit();
  git("rm", "a.ts");
  commit();
  execFileSync(process.execPath, [require.resolve("./dist/cli"), "HEAD~1"], {
    cwd,
  });
  const r = JSON.parse(fs.readFileSync(cwd + "/report/impact.json"));
  assert.equal(r.changed[0].status, "deleted");
  assert.deepEqual(r.cycles, [["b.ts", "c.ts"]]);
  assert.equal(r.impacts[0].snapshot, "base");
  assert.equal(r.warnings.length, 1);
  assert.ok(fs.existsSync(cwd + "/report/index.html"));
});

test("head architecture keeps isolated files and both sides of cycles", () => {
  const a = new Map([
    ["one.js", "import './two'"],
    ["two.js", "import './one'"],
    ["empty.js", ""],
  ]);
  const r = analyze(a, a);
  assert.equal(r.files.length, 3);
  assert.equal(r.graph.length, 2);
  assert.equal(r.impacts.length, 0);
});
test("report escapes hostile filenames and summary keeps them in code blocks", () => {
  const { render, summary } = require("./dist/render");
  const f = "</script><script>alert(1)</script>auth.ts";
  const r = {
    ...analyze(new Map(), new Map([[f, ""]])),
    head: "demo",
    base: "demo",
  };
  assert.ok(!render(r).includes(f));
  assert.ok(summary(r).includes("    Sensitive filename: " + f));
});
test("deleted tests are never recommended", () => {
  const a = new Map([
    ["a.ts", ""],
    ["a.spec.ts", "import './a'"],
  ]);
  assert.deepEqual(analyze(a, new Map()).tests, []);
});
test("tracks relative assets and resolves emitted imports to their source", () => {
  const base = new Map([
    ["tsconfig.json", '{"compilerOptions":{"rootDir":"src","outDir":"dist"}}'],
    ["src/file.ts", "import './file.css'"],
    ["src/file.css", ""],
    ["file.test.cjs", "require('./dist/file')"],
  ]);
  const r = analyze(base, new Map(base).set("src/file.css", "body{}"));
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.tests, ["file.test.cjs"]);
  assert.deepEqual(
    r.impacts[1].path.map((e) => e.to),
    ["src/file.css", "src/file.ts"],
  );
});
test("missing shared tsconfig warns but preserves local paths", () => {
  const a = new Map([
    [
      "tsconfig.json",
      '{"extends":"@example/tsconfig","compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
    ],
    ["src/a.ts", ""],
    ["caller.ts", "import '@/a'"],
  ]);
  const r = analyze(a, new Map(a).set("src/a.ts", "export {}"));
  assert.equal(r.impacts[0].file, "caller.ts");
  assert.equal(
    r.reasons.filter((s) => s.includes("Partial TypeScript")).length,
    1,
  );
});
test("explicit JS imports prefer the tracked runtime file over a declaration sibling", () => {
  const a = new Map([
    ["index.js", ""],
    ["index.d.ts", ""],
    ["test.js", "import './index.js'"],
    ["types.ts", "import type {X} from './index.js'"],
  ]);
  const r = analyze(a, new Map(a).set("index.js", "export {}"));
  assert.deepEqual(r.tests, ["test.js"]);
  assert.deepEqual(
    r.impacts.map((i) => i.file),
    ["test.js"],
  );
  assert.equal(r.graph.find((e) => e.from === "types.ts").to, "index.d.ts");
});

test("reports a two-file cycle without including its downstream callers", () => {
  const base = new Map([
    ["a.ts", "export {}"],
    ["b.ts", "import './a'"],
    ["caller.ts", "import './b'"],
    ["caller.test.ts", "import './caller'"],
  ]);
  const head = new Map(base).set("a.ts", "import './b'");
  const r = analyze(base, head);
  assert.deepEqual(r.cycles, [["a.ts", "b.ts"]]);
  assert.deepEqual(r.tests, ["caller.test.ts"]);
  assert.deepEqual(
    r.impacts.map((i) => i.file),
    ["b.ts", "caller.ts", "caller.test.ts"],
  );
  assert.deepEqual(
    r.impacts[2].path.map((e) => e.from),
    ["b.ts", "caller.ts", "caller.test.ts"],
  );
});

test("overlapping loops form one sorted component; disconnected cycles stay separate", () => {
  const entries = [
    ["z.ts", "import './y'"],
    ["c.ts", "import './b'"],
    ["b.ts", "import './a'; import './c'; import './c'"],
    ["y.ts", "import './z'"],
    ["a.ts", "import './b'"],
  ];
  const head = new Map(entries);
  assert.deepEqual(analyze(head, head).cycles, [
    ["a.ts", "b.ts", "c.ts"],
    ["y.ts", "z.ts"],
  ]);
  const reordered = new Map(entries.reverse());
  assert.deepEqual(
    analyze(reordered, reordered).cycles,
    analyze(head, head).cycles,
  );
});

test("self imports form singleton cycles; isolated and acyclic files do not", () => {
  const head = new Map([
    ["self.ts", "import './self'"],
    ["isolated.ts", ""],
    ["a.ts", "import './b'"],
    ["b.ts", ""],
  ]);
  assert.deepEqual(analyze(head, head).cycles, [["self.ts"]]);
  const acyclic = new Map(head).set("self.ts", "");
  assert.deepEqual(analyze(head, acyclic).cycles, []);
});
