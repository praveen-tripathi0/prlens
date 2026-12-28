const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      process.argv.includes("--live")
        ? "https://praveen-tripathi0.github.io/prlens/demo.html"
        : pathToFileURL("report/index.html").href,
    );
    await page.waitForSelector(".react-flow__edge", { timeout: 5000 });
    assert.equal(await page.locator(".react-flow__node").count(), 8);
    await page.locator(".test").last().click();
    await page.getByText("Evidence from the change").waitFor({ timeout: 3000 });
    assert.equal(await page.locator(".step").count(), 4);
    await page.getByText("Architecture", { exact: true }).click();
    await page.getByPlaceholder("Find a file…").fill("payments");
    await page.locator(".results button").first().click();
    assert.equal(await page.locator("h3").textContent(), "payments.ts");
    await page.locator("input[type=file]").setInputFiles("report/impact.json");
    await page.getByText("Previously 4").waitFor({ timeout: 3000 });
    await page.setViewportSize({ width: 390, height: 840 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    if (!process.argv.includes("--live")) {
      const { analyze } = require("./dist/engine");
      const { render } = require("./dist/render");
      const web = "apps/store/features/navigation/index.ts";
      const mobile = "apps/mobile/features/navigation/index.ts";
      const routes = "src/routes.ts";
      const shared = "packages/shared/one.ts";
      const base = new Map([
        [web, "export const url = '/store'"],
        [mobile, "export const url = '/mobile'"],
        [routes, `import '../${web}'; import '../${mobile}'`],
        [shared, "export const shared = 1"],
      ]);
      const head = new Map(base);
      head.set(web, "export const url = '/new-store'");
      head.set(mobile, "export const url = '/new-mobile'");
      const report = {
        base: "fixture-base",
        head: "fixture-head",
        ...analyze(base, head),
      };
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto("about:blank");
      await page.setContent(render(report));
      const webLabel = page.locator(`.react-flow__node [title="${web}"]`);
      const mobileLabel = page.locator(`.react-flow__node [title="${mobile}"]`);
      await webLabel.waitFor({ timeout: 3000 });
      assert.match(
        await webLabel.textContent(),
        /store\/features\/navigation\/index\.ts$/,
      );
      assert.match(
        await mobileLabel.textContent(),
        /mobile\/features\/navigation\/index\.ts$/,
      );
      assert.ok(
        await webLabel.evaluate((el) => el.scrollWidth <= el.clientWidth),
        "the distinguishing path is visible in the graph",
      );
      await mobileLabel.click();
      assert.equal(await page.locator("h3").textContent(), mobile);
      await page.getByRole("button", { name: "Architecture" }).click();
      const sharedLabel = page.locator(`.react-flow__node [title="${shared}"]`);
      assert.equal(await sharedLabel.textContent(), "TSone.ts");
    }
    assert.deepEqual(errors, []);
    console.log("Browser checks passed");
  } finally {
    await browser.close();
  }
})();

