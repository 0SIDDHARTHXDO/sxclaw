// Run with node website/qa/landing.mjs after installing the root dependencies.
// No production account, network requests, or installer downloads are required.
import { chromium } from "playwright";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const server = spawn(process.execPath, [fileURLToPath(new URL("../server.mjs", import.meta.url))], {
  env: { ...process.env, PORT: "0", SXCLAW_RELEASE_TOKEN: "", SXCLAW_RELEASE_REPO: "" },
  windowsHide: true,
  stdio: ["ignore", "pipe", "inherit"],
});
const config = JSON.parse(await readFile(new URL("../../vercel.json", import.meta.url)));
const csp = config.headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
const version = "1.2.3";
const path = "SXCLAW-Setup-1.2.3-x64-unsigned.exe";
const download = "/updates/windows/" + path;

async function verifyLogoScroll(page, width) {
  const button = page.locator(".logo-motion");
  const wheel = width < 731 ? 240 : 120;
  const expectTurn = (selector, amount) =>
    page.waitForFunction(
      ({ selector, amount }) => {
        const transform = getComputedStyle(document.querySelector(selector)).transform;
        const angle = transform === "none" ? 0 : Math.abs(new DOMMatrix(transform).m12);
        return amount ? angle > amount : angle < 0.001;
      },
      { selector, amount },
    );

  // Windows can request reduced motion even on a machine with WebGL.
  await page.mouse.wheel(0, wheel);
  await expectTurn(".sculpture img", 0.01);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  await button.click();
  await expectTurn(".sculpture", 0.1);
  await page.mouse.wheel(0, -1000);
  await expectTurn(".sculpture", 0);
  await page.reload();
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  await button.click();
  assert.equal(await button.getAttribute("aria-pressed"), "false");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button.waitFor({ state: "hidden" });
  const pause = page.locator(".pause-motion");
  await pause.click();
  const transform = () => page.locator(".sculpture").evaluate((node) => node.style.transform);
  const beforeScroll = await transform();
  await page.mouse.wheel(0, wheel);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await transform(), beforeScroll);
  await pause.click();
  await expectTurn(".sculpture", 0.1);
  await page.mouse.wheel(0, -1000);
  await expectTurn(".sculpture", 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  await page.mouse.wheel(0, wheel);
  await expectTurn(".sculpture", 0.1);
  await page.mouse.wheel(0, -1000);
  await expectTurn(".sculpture", 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button.waitFor({ state: "visible" });
}

let browser;
try {
  const [startup] = await once(server.stdout, "data");
  const url = startup.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser = await chromium.launch({ channel: process.env.SXCLAW_BROWSER || "chrome" });
  for (const width of [1440, 390, 320, 768, 821, 961]) {
    const page = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (width === 390) {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
          return kind === "webgl" ? null : getContext.call(this, kind, ...args);
        };
      });
    }
    let outage = false;
    await page.route("**/*", async (route) => {
      const target = new URL(route.request().url());
      if (target.origin !== url) {
        errors.push(target.origin);
        return route.abort();
      }
      if (target.pathname === "/release.json")
        return outage
          ? route.fulfill({ status: 503, body: "{}" })
          : route.fulfill({ json: { version, download, size: 287750432, sha256: "ac".repeat(32) } });
      if (target.pathname === "/updates/windows/latest.yml")
        return route.fulfill({
          contentType: "application/yaml",
          body: JSON.stringify({
            version,
            path,
            releaseNotes: "- This installer is unsigned.\n- Sample release",
          }),
        });
      if (target.pathname === "/")
        return route.fulfill({
          response: await route.fetch(),
          headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp },
        });
      return route.continue();
    });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    const bounds = await page.evaluate(() =>
      [...document.querySelectorAll(".bar > :is(.brand, nav, .top-download, .menu), .views button")]
        .map((el) => el.getBoundingClientRect()).filter((rect) => rect.width > 0)
        .map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
    for (const [i, rect] of bounds.entries()) {
      assert(rect.left >= 0 && rect.right <= width, "Offscreen navigation at " + width);
      for (const other of bounds.slice(i + 1)) {
        assert(rect.bottom <= other.top || other.bottom <= rect.top ||
          rect.right <= other.left || other.right <= rect.left, "Overlapping buttons at " + width);
      }
    }
    if (width === 390 || width === 1440) await verifyLogoScroll(page, width);
    await page.locator("#open-tour").click();
    await page.locator("#viewer[open] img").evaluate((image) => image.decode());
    assert.equal(await page.locator("#tour-count").textContent(), "01 / 06");
    assert.match(await page.locator(".tour-copy p").textContent(), /TypeScript/);
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator("#tour-count").textContent(), "02 / 06");
    assert.match(await page.locator(".tour-copy p").textContent(), /CMake/);
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "open-tour");
    await page.getByText("New in SXCLAW v1.2.3").click();
    assert.equal(await page.locator("#digest").textContent(), "ac".repeat(32));
    assert.equal(await page.locator(".checksum").isVisible(), true);
    assert.equal(await page.locator(".top-download").getAttribute("href"), download);
    await page.locator("#notes").getByText("Sample release").waitFor();
    await page.locator("#changes").getByText("Sample release").waitFor();
    assert.match(await page.locator("[data-release]").innerText(), /Unsigned build/);
    assert.equal(await page.locator("#release-dialog a").getAttribute("href"), download);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("dialog[open]").count(), 0);
    if (await page.locator(".menu").isVisible()) await page.locator(".menu").click();
    await page.locator('nav a[href="#features"]').click();
    assert(page.url().endsWith("#features"));
    await page.locator('nav a[href="#why"]').waitFor({state: "attached"});
    await page.locator('.tabs [data-file="types"]').click();
    assert.equal(await page.locator("#syntax").innerText(), "TypeScript");
    await page.locator("#diff-file").click();
    assert.equal(await page.locator(".plus").count(), 5);
    await page.locator("#accept").click();
    assert.equal(await page.locator(".minus").count(), 0);
    assert.match(await page.locator("#code-area").innerText(), /salePrice != null/);
    await page.locator("#reset").click();
    await page.locator("#reject").click();
    assert.doesNotMatch(await page.locator("#code-area").innerText(), /salePrice != null/);
    await page.locator("#expand-demo").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".demo.large").count(), 0);
    for (const mode of ["mobile", "desktop", "review", "refactor", "operator", "about"]) {
      await page.locator('[data-mode="' + mode + '"]').click();
      await page.locator("#preview").evaluate((img) => img.decode());
      await page.locator("#preview-link").click();
      await page.locator("#viewer[open] img").evaluate((img) => img.decode());
      if (mode === "about") {
        await page.keyboard.press("ArrowRight");
        assert.match(await page.locator("#viewer img").getAttribute("src"), /aurora-78/);
        await page.locator('[data-step="-1"]').click();
        assert.match(await page.locator("#viewer img").getAttribute("src"), /about-78/);
      }
      await page.locator("#viewer .dismiss").click();
    }
    await page.locator('[data-guide="local"]').click();
    assert(await page.locator("#local").isVisible());
    await page.locator('a[href="#data"]').click();
    assert(await page.locator("#data p").isVisible());
    assert.equal(await page.locator("#download [data-download]").getAttribute("href"), download);
    if (await page.locator(".menu").isVisible()) await page.locator(".menu").click();
    await page.locator('nav a[href="#developer"]').click();
    assert(page.url().endsWith("#developer"));
    assert.equal(await page.locator("#developer-title").innerText(), "Siddharth");
    assert.equal(await page.locator("#developer .kicker").textContent(), "Founder & Developer");
    await page.locator("#developer img").evaluate((image) => image.decode());
    assert.match(await page.locator(".founder-quote blockquote").innerText(), /run it yourself/);
    assert(await page.locator("#developer a").isVisible());
    assert.equal(
      await page.locator(".sculpture img").evaluate((element) => getComputedStyle(element).visibility),
      "visible",
    );
    await page.locator('[data-scope="preview"]').click();
    await page.locator("#find-notes").fill("0.1.65");
    await page.getByText(/No matching builds/).waitFor();
    await page.locator('[data-scope="release"]').click();
    assert.equal(await page.locator(".archive details").count(), 1);
    await page.locator(".archive summary").click();
    assert.match(await page.locator(".archive details[open] p").innerText(), /Siddharth/);
    await page.locator("#find-notes").fill("");
    await page.locator('[data-scope="all"]').click();
    await page.locator("#more-notes").click();
    assert.equal(await page.locator(".archive details").count(), 10);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width === 1440) {
      await page.locator(".checksum summary").click();
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: async (text) => (window.testCopy = text) },
        });
      });
      await page.locator("#copy-digest").click();
      assert.equal(await page.evaluate(() => window.testCopy), "ac".repeat(32));
      await page.locator(".archive summary").first().click();
      await page.locator(".archive details[open] p").waitFor();
    }
    if (width === 390) {
      outage = true;
      await page.reload();
      await page.locator("[data-release]").filter({ hasText: "unavailable" }).waitFor();
      await page.locator(".opening [data-download]").click();
      await page.locator("#release-status:focus").waitFor();
      assert(page.url().endsWith("#download"));
    }
    assert.deepEqual(errors, []);
    console.log("PASS landing page at", width, "px");
    await page.close();
  }
} finally {
  server.kill();
  await browser?.close();
}

