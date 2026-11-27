import { arbOnce, settle } from "../arb-bot.js";

async function main() {
  const recs = await arbOnce();
  for (const r of recs) console.log(JSON.stringify(await settle(r)));
  console.log("trades", recs.length);
}
main();
