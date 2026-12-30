import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
const base = process.env.BASE ?? "http://127.0.0.1:3417"; const sleep = ms => new Promise(r => setTimeout(r, ms));
const stages = [["m0", 0, 0], ["m1", 8, 0], ["m2", 3000, 0], ["m3", 91000, 0], ["end", 8.3e9, 1]];
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const ses = [];
for (const s of stages) ses.push(await (await fetch(base + "/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json());
await sleep(7000);
const db = new DatabaseSync("data/test.db");
const texts = ["올해는 건강하기를", "가족 모두 행복하길", "새 직장에서 잘 적응하기", "여행 많이 다니기", "매일 감사하는 마음으로", "합격하게 해주세요", "사랑하는 사람과 더 많이", "빚 다 갚기!", "운동 꾸준히 하기", "부모님 오래오래 건강하시길", "책 50권 읽기", "마음의 평화"];
stages.forEach(([n, total, end], i) => {
  const rid = ses[i].rooms[0].id; const uid = ses[i].user.id;
  const st = JSON.parse(db.prepare("select state from rooms where id=?").get(rid).state);
  st.total = total; st.vault = total / 2; st.lastSettle = Date.now(); st.lastOnlineAt = Date.now();
  db.prepare("update rooms set state=?, status=?, finished_at=? where id=?").run(JSON.stringify(st), end ? "archived" : "active", end ? Date.now() : null, rid);
  if (end) texts.forEach((t, k) => db.prepare("insert into wishes (room_id,user_id,text,vis,created_at) values (?,?,?,?,?)").run(rid, uid, t, k === 3 ? "private" : "room", Date.now() + k));
});
db.close();
for (const [vp, w, h] of [["pc", 1280, 800], ["mobile", 390, 844]]) {
  for (let i = 0; i < stages.length; i++) {
    if (vp === "mobile" && ![0, 2, 4].includes(i)) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addInitScript(t => localStorage.setItem("sunrise.token", t), ses[i].token);
    const page = await ctx.newPage(); const errs = []; page.on("pageerror", e => errs.push(e.message));
    await page.goto(base); await sleep(i === 4 ? 1500 : 2500);
    if (i === 4) { await page.screenshot({ path: `tmp-shots/${vp}-end-a.png` }); await page.evaluate(() => document.querySelector('[data-act="dismiss"]')?.click()); await sleep(6500); }
    await page.screenshot({ path: `tmp-shots/${vp}-${stages[i][0]}.png` });
    if (errs.length) console.log("ERR", errs); await ctx.close();
  }
}
await browser.close(); console.log("ok");
