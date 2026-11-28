import { chromium } from "playwright";
async function main() {
  const b = await chromium.launch({ channel: "chrome" });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(process.argv[2], { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll("body *").forEach((e) => {
      const rc = e.getBoundingClientRect();
      if (rc.right > window.innerWidth + 1 && !(e.closest(".table-wrap"))) out.push(`${e.tagName}.${(e as HTMLElement).className} w=${Math.round(rc.width)} r=${Math.round(rc.right)} ${(e.textContent || "").slice(0, 50)}`);
    });
    return out.slice(0, 12);
  });
  console.log(r.join("\n"));
  await b.close();
}
main();
