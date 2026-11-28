/**
 * Records a headed 1920x1080 walkthrough of the deployed multipage site to demo/.
 *   npx tsx src/dev/record-demo.ts [baseUrl]
 */
import { chromium, type Page } from "playwright";
import { mkdirSync, renameSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../config.js";

const base = (process.argv[2] ?? "https://akinbola247.github.io/parallax-reactive/").replace(/\/?$/, "/");
const out = resolve(ROOT, "demo");

async function smoothScroll(page: Page, to: number, ms = 1600) {
  await page.evaluate(
    async ([target, dur]) => {
      const start = window.scrollY;
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const step = (now: number) => {
          const k = Math.min(1, (now - t0) / (dur as number));
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          window.scrollTo(0, start + ((target as number) - start) * e);
          if (k < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
    },
    [to, ms],
  );
}
async function scrollToSel(page: Page, sel: string, offset = -80) {
  const y = await page.evaluate(
    ([s, o]) => {
      const el = document.querySelector(s as string);
      return el ? el.getBoundingClientRect().top + window.scrollY + (o as number) : 0;
    },
    [sel, offset],
  );
  await smoothScroll(page, y);
}

async function main() {
  rmSync(resolve(out, "raw"), { recursive: true, force: true });
  mkdirSync(resolve(out, "raw"), { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--window-size=1920,1080"] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: resolve(out, "raw"), size: { width: 1920, height: 1080 } } });
  const page = await ctx.newPage();
  const pause = (ms: number) => page.waitForTimeout(ms);
  const nav = async (label: string) => {
    await page.locator(".site-nav").getByRole("link", { name: label, exact: true }).click();
    await page.waitForLoadState("networkidle");
    await pause(1500);
  };

  // 1. overview
  await page.goto(base, { waitUntil: "networkidle" });
  await pause(4500);
  await smoothScroll(page, 700);
  await pause(3000);
  await smoothScroll(page, 1500);
  await pause(3500);

  // 2. mechanism
  await nav("Mechanism");
  await pause(2000);
  await scrollToSel(page, 'input[type="range"]', -420);
  const slider = page.locator('input[type="range"]').first();
  const box = await slider.boundingBox();
  if (box) {
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let k = 0; k <= 40; k++) {
      await page.mouse.move(box.x + 2 + (box.width * 0.7 * k) / 40, box.y + box.height / 2);
      await pause(60);
    }
    await page.mouse.up();
  }
  await pause(1500);
  await smoothScroll(page, 2100);
  await pause(3500);

  // 3. live
  await nav("Live");
  await pause(5000);
  await smoothScroll(page, 420);
  await pause(4000);
  await page.getByRole("button", { name: "Replay", exact: true }).click();
  await pause(800);
  await page.getByRole("button", { name: /Play benchmark/ }).click();
  await pause(9000);

  // 4. loops -> one loop
  await nav("Loops");
  await pause(6000);
  await smoothScroll(page, 760);
  await pause(1500);
  await page.locator("tbody tr").nth(6).click();
  await page.waitForLoadState("networkidle");
  await pause(6500);
  await smoothScroll(page, 650);
  await pause(3000);

  // 5. latency
  await nav("Latency");
  await pause(2500);
  await scrollToSel(page, ".panel svg", -160);
  const dots = page.locator("svg g[tabindex]");
  for (let i = 0; i < Math.min(5, await dots.count()); i++) {
    await dots.nth(i * 7).hover({ force: true });
    await pause(700);
  }
  await pause(1500);
  await smoothScroll(page, 1500);
  await pause(3000);
  await scrollToSel(page, "h2 + .callout", -120);
  await pause(6000);

  // 6. contracts and docs
  await nav("Contracts");
  await pause(4000);
  await smoothScroll(page, 900);
  await pause(3000);
  await nav("Docs");
  await pause(4000);

  await ctx.close();
  await browser.close();
  const files = readdirSync(resolve(out, "raw")).filter((f) => f.endsWith(".webm"));
  const latest = files.sort().pop();
  if (latest) renameSync(resolve(out, "raw", latest), resolve(out, "parallax-walkthrough.webm"));
  rmSync(resolve(out, "raw"), { recursive: true, force: true });
  console.log("saved demo/parallax-walkthrough.webm");
}
main();
