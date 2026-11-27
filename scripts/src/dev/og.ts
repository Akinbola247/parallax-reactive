/** Renders web/brand/og.html to web/public/og.png (1200x630). */
import { chromium } from "playwright";
import { resolve } from "node:path";
import { ROOT } from "../config.js";

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto("file://" + resolve(ROOT, "web/brand/og.html"), { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: resolve(ROOT, "web/public/og.png") });
  await browser.close();
}
main();
