import ts from "typescript";
import path from "node:path";
const p = path.posix;
export type Tree = Map<string, string>;
type Edge = { from: string; to: string; line: number; specifier: string };
const isTest = (s: string) =>
  /(^|\/)(__tests__|tests?)\/|(^|[/.])(test|spec)\.[cm]?[jt]sx?$/i.test(s);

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

// Kosaraju's two passes find strongly connected components without recursion
// (long import chains should not exhaust the JavaScript call stack).
function circularImports(graph: Edge[]): string[][] {
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const { from, to } of graph) {
    if (!outgoing.has(from)) outgoing.set(from, []);
    if (!outgoing.has(to)) outgoing.set(to, []);
    if (!incoming.has(from)) incoming.set(from, []);
    if (!incoming.has(to)) incoming.set(to, []);
    outgoing.get(from)!.push(to);
    incoming.get(to)!.push(from);
  }

  const seen = new Set<string>();
  const finished: string[] = [];
  for (const root of outgoing.keys()) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack = [{ file: root, next: 0 }];
    while (stack.length) {
      const visit = stack[stack.length - 1];
      const edges = outgoing.get(visit.file)!;
      if (visit.next === edges.length) {
        finished.push(visit.file);
        stack.pop();
      } else {
        const file = edges[visit.next++];
        if (!seen.has(file)) {
          seen.add(file);
          stack.push({ file, next: 0 });
        }
      }
    }
  }

  seen.clear();
  const cycles: string[][] = [];
  for (const root of finished.reverse()) {
    if (seen.has(root)) continue;
    seen.add(root);
    const component: string[] = [];
    const stack = [root];
    while (stack.length) {
      const file = stack.pop()!;
      component.push(file);
      for (const caller of incoming.get(file)!) {
        if (!seen.has(caller)) {
          seen.add(caller);
          stack.push(caller);
        }
      }
    }
    if (component.length > 1 || outgoing.get(root)!.includes(root))
      cycles.push(component.sort());
  }
  // Components are disjoint, so their first sorted members are unique.
  return cycles.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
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
    cycles: circularImports(graph),
    files: [
      ...new Set(
        [...head.keys()]
          .filter((f) => /\.[cm]?[jt]sx?$/i.test(f))
          .concat(graph.map((e) => e.to)),
      ),
    ],
  };
}
