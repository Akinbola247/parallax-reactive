/**
 * Records a headed 1920x1080 walkthrough of the deployed site to demo/.
 *   npx tsx src/dev/record-demo.ts [url]
 */
import { chromium } from "playwright";
import { mkdirSync, renameSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../config.js";

const url = process.argv[2] ?? "https://akinbola247.github.io/parallax-reactive/";
const out = resolve(ROOT, "demo");

async function main() {
  mkdirSync(resolve(out, "raw"), { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--window-size=1920,1080"] });
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: { dir: resolve(out, "raw"), size: { width: 1920, height: 1080 } },
  });
  const page = await ctx.newPage();
  const pause = (ms: number) => page.waitForTimeout(ms);
  const scrollTo = async (sel: string, offset = -70) => {
    await page.evaluate(
      ([s, o]) => {
        const el = document.querySelector(s as string);
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + (o as number), behavior: "smooth" });
      },
      [sel, offset],
    );
    await pause(1400);
  };

  await page.goto(url, { waitUntil: "networkidle" });
  await pause(4000); // hero
  await scrollTo("#instrument");
  await pause(2500);
  const replay = page.getByRole("button", { name: "Replay", exact: true });
  if (await replay.isEnabled()) await replay.click();
  await pause(800);
  await page.getByRole("button", { name: /Play benchmark/ }).click();
  await scrollTo("#instrument", 300);
  await pause(9000); // benchmark playback at 6x
  await scrollTo("#loop");
  await pause(5500); // the selected loop animates in real time
  const opts = page.locator(".trace-list button");
  for (const i of [3, 7]) {
    if ((await opts.count()) > i) {
      await opts.nth(i).click();
      await pause(5000);
    }
  }
  await scrollTo("#latency");
  const dots = page.locator("#latency svg g[tabindex]");
  for (let i = 0; i < Math.min(4, await dots.count()); i++) {
    await dots.nth(i * 3).hover({ force: true });
    await pause(900);
  }
  await pause(2500);
  await scrollTo("#window");
  await pause(6000);
  await scrollTo("#mechanism");
  await pause(4000);
  const slider = page.locator('#mechanism input[type="range"]');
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
  await pause(2500);
  await scrollTo("#contracts");
  await pause(5000);
  await scrollTo("#top", 0);
  await pause(2500);

  await ctx.close();
  await browser.close();
  const files = readdirSync(resolve(out, "raw")).filter((f) => f.endsWith(".webm"));
  const latest = files.sort().pop();
  if (latest) renameSync(resolve(out, "raw", latest), resolve(out, "parallax-walkthrough.webm"));
  console.log("saved demo/parallax-walkthrough.webm");
}
main();
