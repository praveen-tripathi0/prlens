import ts from "typescript";
import path from "node:path";
const p = path.posix;
export type Tree = Map<string, string>;
type Edge = { from: string; to: string; line: number; specifier: string };
const isTest = (s: string) =>
  /(^|\/)(__tests__|tests?)\/|(^|[/.])(test|spec)\.[cm]?[jt]sx?$/i.test(s);

function workspaceEntries(files: Tree) {
  const entries = new Map<string, string | undefined>();
  function manifest(file: string) {
    const text = files.get(file);
    if (!text) return;
    const { config, error } = ts.parseConfigFileTextToJson(file, text);
    if (!error) return config;
  }

  const patterns = manifest("/repo/package.json")?.workspaces;
  if (
    !Array.isArray(patterns) ||
    !patterns.length ||
    !patterns.every((s) => typeof s === "string" && /^([\w.-]+\/)+\*$/.test(s))
  )
    return entries;

  const roots = new Set(patterns.map((s) => p.join("/repo", p.dirname(s))));
  for (const file of files.keys()) {
    if (!file.endsWith("/package.json")) continue;
    const dir = p.dirname(file);
    if (!roots.has(p.dirname(dir))) continue;
    const { name, types } = manifest(file) ?? {};
    if (typeof name !== "string" || !/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name))
      continue;

    // Reserve the name even when its entry is missing. A second match is ambiguous.
    const entry =
      typeof types === "string" && !p.isAbsolute(types)
        ? p.join(dir, types)
        : "";
    entries.set(
      name,
      !entries.has(name) &&
        entry.startsWith(dir + "/") &&
        /\.[cm]?tsx?$/i.test(entry) &&
        files.has(entry)
        ? entry
        : undefined,
    );
  }
  return entries;
}

function index(tree: Tree) {
  const files = new Map(
    [...tree].map(([name, value]) => ["/repo/" + name, value]),
  );
  const host = {
    fileExists: (s: string) => files.has(s),
    readFile: (s: string) => files.get(s),
    getCurrentDirectory: () => "/repo",
    useCaseSensitiveFileNames: true,
    readDirectory: () => [] as string[],
  };
  const options: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
  };
  const configNotes: string[] = [];
  const config = files.get("/repo/tsconfig.json");
  if (config !== undefined) {
    const parsed = ts.parseConfigFileTextToJson("/repo/tsconfig.json", config);
    if (parsed.error) throw Error("Invalid tsconfig.json");
    const result = ts.parseJsonConfigFileContent(parsed.config, host, "/repo");
    const errors = result.errors.filter((e) => {
      if (e.code === 6053) {
        configNotes.push(ts.flattenDiagnosticMessageText(e.messageText, " "));
        return false;
      }
      return ![18002, 18003].includes(e.code);
    });
    if (errors.length)
      throw Error(
        errors
          .map((e) => ts.flattenDiagnosticMessageText(e.messageText, " "))
          .join("\n"),
      );
    Object.assign(options, result.options);
  }
  const workspaces = workspaceEntries(files);
  const reverse = new Map<string, Edge[]>();
  const unresolved: string[] = [];
  for (const [file, body] of files) {
    if (!/\.[cm]?[jt]sx?$/i.test(file)) continue;
    const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest);
    function visit(n: ts.Node) {
      let arg: ts.Node | undefined;
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n))
        arg = n.moduleSpecifier;
      if (ts.isExternalModuleReference(n)) arg = n.expression;
      if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(n.expression) && n.expression.text === "require"))
      )
        arg = n.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        const specifier = arg.text;
        let target = ts.resolveModuleName(specifier, file, options, host)
          .resolvedModule?.resolvedFileName;
        if (
          specifier.startsWith(".") &&
          /\.[cm]?jsx?$/i.test(specifier) &&
          target &&
          /\.d\.[cm]?ts$/i.test(target) &&
          !(ts.isImportDeclaration(n) && n.importClause?.isTypeOnly) &&
          !(ts.isExportDeclaration(n) && n.isTypeOnly)
        ) {
          const runtime = p.resolve(p.dirname(file), specifier);
          if (files.has(runtime)) target = runtime;
        }
        if (!target && specifier.startsWith(".")) {
          const direct = p.resolve(p.dirname(file), specifier);
          if (files.has(direct)) target = direct;
          else if (
            options.outDir &&
            options.rootDir &&
            direct.startsWith(options.outDir + "/") &&
            !options.noEmit &&
            !options.emitDeclarationOnly &&
            !options.outFile
          ) {
            const sourcePath = p.join(
              options.rootDir,
              p.relative(options.outDir, direct),
            );
            target = ts.resolveModuleName(sourcePath, file, options, host)
              .resolvedModule?.resolvedFileName;
          }
        }
        target ??= workspaces.get(specifier);
        const line =
          source.getLineAndCharacterOfPosition(arg.getStart(source)).line + 1;
        const from = p.relative("/repo", file);
        if (target && files.has(target)) {
          const to = p.relative("/repo", target);
          if (!reverse.has(to)) reverse.set(to, []);
          reverse.get(to)!.push({ from, to, line, specifier });
        } else if (specifier.startsWith("."))
          unresolved.push(from + ":" + line + " " + specifier);
      }
      ts.forEachChild(n, visit);
    }
    visit(source);
  }
  return { reverse, unresolved, configNotes };
}

export function analyze(base: Tree, head: Tree) {
  const changed = [...new Set([...base.keys(), ...head.keys()])]
    .sort()
    .filter((f) => base.get(f) !== head.get(f))
    .map((file) => ({
      file,
      status: !head.has(file)
        ? "deleted"
        : !base.has(file)
          ? "added"
          : "modified",
    }));
  const roots = new Set(changed.map((c) => c.file));
  const graph: Edge[] = [];
  const affected = new Map<
    string,
    { file: string; test: boolean; snapshot: string; path: Edge[] }
  >();
  const warnings: string[] = [];
  const notes = new Set<string>();
  for (const [snapshot, tree] of [
    ["head", head],
    ["base", base],
  ] as const) {
    const { reverse, unresolved, configNotes } = index(tree);
    for (const note of configNotes) notes.add(note);
    if (snapshot === "head") {
      warnings.push(...unresolved);
      for (const group of reverse.values()) graph.push(...group);
    }
    const paths = new Map<string, Edge[]>();
    for (const file of roots) if (tree.has(file)) paths.set(file, []);
    // Map iteration visits appended entries in breadth-first order.
    for (const [file, route] of paths) {
      for (const edge of reverse.get(file) ?? []) {
        if (paths.has(edge.from)) continue;
        const chain = [...route, edge];
        paths.set(edge.from, chain);
        if (
          head.has(edge.from) &&
          !roots.has(edge.from) &&
          !affected.has(edge.from)
        )
          affected.set(edge.from, {
            file: edge.from,
            test: isTest(edge.from),
            snapshot,
            path: chain,
          });
      }
    }
  }
  const impacts = [...affected.values()];
  const tests = [...changed.map((c) => c.file), ...affected.keys()].filter(
    (f) => head.has(f) && isTest(f),
  );
  const reasons: string[] = [];
  const modules = [...roots, ...affected.keys()].filter((f) => !isTest(f));
  for (const f of modules)
    if (/auth|checkout|payment|billing|permission/i.test(f))
      reasons.push("Sensitive filename: " + f);
  if (changed.some((c) => c.status === "deleted"))
    reasons.push("Files removed");
  for (const note of notes)
    reasons.push(
      "Partial TypeScript configuration. " +
        note +
        " Some dependencies may be missing.",
    );
  if (warnings.length) reasons.push("Unresolved relative imports");
  if (impacts.length >= 10) reasons.push("At least 10 affected files");
  return {
    changed,
    impacts,
    tests,
    reasons,
    warnings,
    graph,
    files: [
      ...new Set(
        [...head.keys()]
          .filter((f) => /\.[cm]?[jt]sx?$/i.test(f))
          .concat(graph.map((e) => e.to)),
      ),
    ],
  };
}
