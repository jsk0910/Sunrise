import { chromium } from "playwright-core";
import { DatabaseSync } from "node:sqlite";
const base = process.env.BASE ?? "http://127.0.0.1:3417"; const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 1100 } });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
await p.goto(base); await sleep(1500);
const token = await p.evaluate(() => localStorage.getItem("sunrise.token")); const rid = await p.evaluate(() => localStorage.getItem("sunrise.room"));
await p.locator("#wishBtn").click(); await p.locator("#wtext").fill("올해는 사랑하는 사람들과 더 많이 웃고, 건강하게 한 걸음씩 나아가기를"); await p.locator("#wgo").click(); await sleep(600);
await p.close(); await sleep(7000); // 연결 종료 후 방이 메모리에서 내려가길 기다림
const db = new DatabaseSync("data/test.db");
const st = JSON.parse(db.prepare("select state from rooms where id=?").get(rid).state); st.total = 8.3e9;
db.prepare("update rooms set status='archived', finished_at=?, state=? where id=?").run(Date.now(), JSON.stringify(st), rid); db.close();
const p2 = await ctx.newPage(); p2.on("pageerror", e => errs.push(e.message));
await p2.addInitScript(([t, r]) => { localStorage.setItem("sunrise.token", t); localStorage.setItem("sunrise.room", r); }, [token, rid]);
await p2.goto(base); await sleep(2000);
await p2.locator('[data-act="card"]').click(); await sleep(800);
await p2.locator(".cardprev").screenshot({ path: "tmp-shots/card.png" });
console.log("errors:", errs.length ? errs : "none"); await browser.close();
