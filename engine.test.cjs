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
  git("add", ".");
  commit();
  git("rm", "a.ts");
  commit();
  execFileSync(process.execPath, [require.resolve("./dist/cli"), "HEAD~1"], {
    cwd,
  });
  const r = JSON.parse(fs.readFileSync(cwd + "/report/impact.json"));
  assert.equal(r.changed[0].status, "deleted");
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

function shop() {
  return new Map([
    ["package.json", '{"workspaces":["packages/*"]}'],
    [
      "packages/auth/package.json",
      '{"name":"@shop/auth","types":"src/index.ts"}',
    ],
    ["packages/auth/src/index.ts", "export const active = true"],
    ["packages/checkout/package.json", '{"name":"@shop/checkout"}'],
    [
      "packages/checkout/src/cart.ts",
      "// cart\nimport { active } from '@shop/auth'",
    ],
    ["packages/checkout/src/cart.test.ts", "import './cart'"],
  ]);
}

test("a workspace entry reaches its caller and test without node_modules", () => {
  const base = shop();
  const entry = "packages/auth/src/index.ts";
  const cart = "packages/checkout/src/cart.ts";
  const spec = "packages/checkout/src/cart.test.ts";
  const r = analyze(
    base,
    new Map(base).set(entry, "export const active = false"),
  );
  assert.deepEqual(r.tests, [spec]);
  const affected = r.impacts.find((i) => i.file === spec);
  assert.equal(affected.snapshot, "head");
  assert.deepEqual(affected.path, [
    { from: cart, to: entry, line: 2, specifier: "@shop/auth" },
    { from: spec, to: cart, line: 1, specifier: "./cart" },
  ]);

  const removed = new Map(base);
  removed.delete(entry);
  const deletion = analyze(base, removed);
  assert.equal(deletion.impacts.find((i) => i.file === spec).snapshot, "base");
  assert.equal(
    deletion.graph.some((e) => e.specifier === "@shop/auth"),
    false,
  );
});

test("TypeScript paths take precedence over workspace package names", () => {
  const tree = shop()
    .set(
      "tsconfig.json",
      '{"compilerOptions":{"paths":{"@shop/auth":["./mock.ts"]}}}',
    )
    .set("mock.ts", "");
  const r = analyze(tree, tree);
  assert.equal(r.graph.find((e) => e.specifier === "@shop/auth").to, "mock.ts");
});

test("ambiguous workspace names and untracked entry points add no edge", () => {
  const duplicate = shop()
    .set("packages/other/src/index.ts", "")
    .set(
      "packages/other/package.json",
      '{"name":"@shop/auth","types":"src/index.ts"}',
    );
  const missing = shop().set(
    "packages/auth/package.json",
    '{"name":"@shop/auth","types":"missing.ts"}',
  );
  const outside = shop().set(
    "packages/auth/package.json",
    '{"name":"@shop/auth","types":"../checkout/src/cart.ts"}',
  );
  for (const tree of [duplicate, missing, outside]) {
    const r = analyze(tree, tree);
    assert.deepEqual(
      r.graph.map((e) => e.specifier),
      ["./cart"],
    );
  }
});
