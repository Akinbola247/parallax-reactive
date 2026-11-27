/** Full-page screenshots of the site at desktop and phone widths (dev aid). */
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:3211/";
const out = process.argv[3] ?? "/tmp/parallax-shot";

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const [name, vp] of [
    ["desktop", { width: 1440, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ] as const) {
    const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(4500);
    await page.screenshot({ path: `${out}-${name}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(name, "horizontal overflow px:", overflow, "errors:", errors.slice(0, 5));
    await page.close();
  }
  await browser.close();
}
main();
