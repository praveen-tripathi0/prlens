# PRLens

Trace a pull request through JavaScript and TypeScript imports. Open a standalone React Flow report with the changed files, downstream modules, suggested tests and source lines behind each finding.

**[Try the interactive demo](https://praveen-tripathi0.github.io/prlens/demo.html)** · [Install the Action](#add-prlens-to-your-repository) · [Share a review experience](https://github.com/praveen-tripathi0/prlens/issues/new?template=feedback.md)

Select **orders.test.ts** to follow four import steps back to **auth.ts**. The demo uses synthetic data.

### Run once on your branch

From a Git checkout with Node 22+, npm and both revisions available, run the released CLI without a global install.

```sh
npm exec --yes --package=https://github.com/praveen-tripathi0/prlens/releases/download/v0.3.0/prlens-0.3.0.tgz -- prlens origin/main HEAD
```

Open `report/index.html`. Choose a different base if your default branch is not main. The CLI reads committed files and writes local reports. No repository contents are uploaded by PRLens.

[![PRLens checks](https://github.com/praveen-tripathi0/prlens/actions/workflows/prlens.yml/badge.svg?event=pull_request)](https://github.com/praveen-tripathi0/prlens/actions/workflows/prlens.yml) · [Release downloads](https://github.com/praveen-tripathi0/prlens/releases) · [Compatibility](COMPATIBILITY.md) · [Contribute](CONTRIBUTING.md)

![Sample authentication change with a test selected in the impact graph](demo.png)

## Add PRLens to your repository

Save this as `.github/workflows/prlens.yml`. Open a pull request and look under **Actions → PRLens → Summary**. Download the **prlens-impact** artifact, unzip it and open index.html locally. The read-only job analyzes Git objects without installing or running the target project.

```yaml
name: PRLens
on: pull_request
permissions:
  contents: read
jobs:
  impact:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
          persist-credentials: false
          ref: ${{ github.event.pull_request.base.sha }}
      - uses: praveen-tripathi0/prlens@7c014200021c4cda2d80140d9c0cd3bc8ae58b03
```

The pinned action builds its own dependencies on the runner. The CLI can run offline after installation. No API keys are needed. To report a missed path, [open an analysis issue](https://github.com/praveen-tripathi0/prlens/issues/new?template=analysis.md).

## Try the demo

Use Node 22 or later and Git. From this repository run

    npm ci
    npm run demo

Open `report/index.html` in a browser. The fictional authentication change affects four modules and three tests. Select a test to follow its import chain. Switch to Architecture to see connections across the head revision. Search by path to navigate large projects. The graph displays up to 80 files at once. To compare counts, load a previous impact.json from disk.

## Analyze a Git checkout

Run `npm run build` here. From any target checkout with both commits and their history available, run

    node /absolute/path/to/prlens/dist/cli.js origin/main HEAD report

PRLens compares the merge base with the committed head. It ignores working tree edits. The output folder receives index.html, impact.json and summary.md, replacing prior reports. These include internal file paths and import names. Share them only with authorized reviewers.

## Reading evidence

Arrows point from an imported file to its callers. Each step identifies the importing file, one-based source line, module specifier and resolved target. Impact selects one shortest path per dependent, preferring head evidence. Base-only paths can reveal removed dependencies. Renames appear as deletion and addition. Changed files are excluded from dependent counts. Existing changed or affected tests are suggested by filename or directory convention. The analyzer never runs them.

The `cycles` array in `impact.json` groups mutually reachable files in the head import graph. Each group is sorted, and singleton groups appear only for self-imports. One-way callers, acyclic files and cycles removed from the head revision are excluded. The field uses the same static import edges; it does not change impact counts or indicate runtime execution order.

Review flags use sensitive filename keywords, deletions, unresolved relative imports or ten or more affected files including tests. These are heuristics. Static dependencies cannot prove a bug or establish test coverage.

## Development

- `npm test` builds the CLI and runs analysis, Git integration and report tests.
- `npm run test:browser` runs Chrome headlessly against the offline demo. Requires Google Chrome.
- `npm pack` produces an installable archive. The only runtime npm dependency is TypeScript.

## Scope

Static JS and TS imports, re-exports, literal dynamic imports and require calls. Type-only edges count. Uses one root tsconfig and tracked files. External config presets, nested projects, installed packages, computed paths and runtime wiring may be unsupported or missed. Only unresolved relative imports are flagged. The CLI holds both snapshots in memory with a 256 MiB Git output limit per command.

MIT license.
Tracked relative assets are included as graph endpoints. For missing relative imports under an explicit TypeScript outDir, PRLens infers source paths from rootDir when both are configured. This mapping assumes a standard compiler layout.
