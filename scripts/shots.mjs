// 단계별 스크린샷(개발 확인용): node scripts/shots.mjs
import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
const base = process.env.BASE ?? "http://127.0.0.1:3417";
const stages = [
  ["s0", 0, [0,0,0,0,0,0,0,0]],
  ["s1", 300, [2,1,0,0,0,0,0,0]],
  ["s2", 91000, [6,4,3,1,0,0,0,0]],
  ["s3", 2.7e7, [10,6,5,4,2,3,0,0]],
  ["s4", 8.6e8, [12,7,6,8,5,8,3,0]],
  ["s5", 8.3e9, [14,7,8,12,6,10,6,2]],
];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", args: ["--no-sandbox"] });
const sessions = [];
for (const s of stages) sessions.push(await (await fetch(base + "/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json());
await sleep(7000); // 서버 메모리에서 방이 내려가길 기다림
const db = new DatabaseSync("data/test.db");
stages.forEach(([name, total, counts], i) => {
  const rid = sessions[i].rooms[0].id;
  const st = JSON.parse(db.prepare("select state from rooms where id=?").get(rid).state);
  st.total = total; st.vault = total * 0.5; st.counts = counts; st.clickLevel = 3; st.lastSettle = Date.now(); st.lastOnlineAt = Date.now();
  db.prepare("update rooms set state=?, status=?, finished_at=? where id=?").run(JSON.stringify(st), name === "s5" ? "archived" : "active", name === "s5" ? Date.now() : null, rid);
});
db.close();
for (const [vp, w, h] of [["pc", 1280, 800], ["mobile", 390, 844]]) {
  for (let i = 0; i < stages.length; i++) {
    if (vp === "mobile" && ![0, 3, 5].includes(i)) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript(t => localStorage.setItem("sunrise.token", t), sessions[i].token);
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", e => errs.push(e.message)); page.on("console", m => m.type() === "error" && errs.push(m.text()));
    await page.goto(base); await sleep(2500);
    if (i === 3) { for (let k = 0; k < 6; k++) { await page.mouse.click(w / 2, h * 0.6); await sleep(60); } }
    await page.screenshot({ path: `tmp-shots/${vp}-${stages[i][0]}.png` });
    if (errs.length) console.log(vp, stages[i][0], "ERRORS", errs);
    await ctx.close();
  }
}
await browser.close(); console.log("shots done");
