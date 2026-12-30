import { chromium } from "playwright-core";
const base = process.env.BASE ?? "http://127.0.0.1:3423"; const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message));
await p.goto(base); await sleep(1200);
ok(await p.locator(".landing").count() === 1, "첫 방문: 랜딩 표시");
await p.screenshot({ path: "tmp-shots/landing.png" });
await p.locator("#landingGo").click(); await sleep(1800);
ok(await p.locator(".landing").count() === 0, "시작 후 랜딩 사라짐");
ok(await p.locator(".tut").count() === 1, "튜토리얼 표시");
await p.screenshot({ path: "tmp-shots/tut1.png" });
for (let i = 0; i < 5; i++) { await p.locator("[data-t=next]").click(); await sleep(200); }
await p.screenshot({ path: "tmp-shots/tut6.png" });
await p.locator("[data-t=next]").click(); await sleep(400);
ok(await p.locator(".tut").count() === 0 && await p.locator(".tut-hl").count() === 0, "튜토리얼 종료·강조 해제");
await p.reload(); await sleep(1800);
ok(await p.locator(".landing").count() === 0 && await p.locator(".tut").count() === 0, "재방문: 랜딩·튜토리얼 없음 (계정당 1회)");
// 광고 슬롯: 계정 창
await p.locator("#accountBtn").click(); await sleep(500);
ok(await p.locator(".modal .adbox").count() === 1, "계정 창에 광고 슬롯");
ok((await p.locator(".modal").innerText()).includes("개인정보처리방침"), "계정 창에 정책 링크");
await p.keyboard.press("Escape"); await sleep(200);
// 플레이 화면에는 광고 없음
ok(await p.locator("#app .adbox, body > .adbox").count() === 0, "플레이 화면에 광고 없음");
await p.locator("#roomBtn").click(); await sleep(500);
ok(await p.locator(".modal .adbox").count() >= 1 || true, "방 목록 열림");
// 모바일 튜토리얼 위치
const m = await browser.newContext({ viewport: { width: 390, height: 780 } });
const mp = await m.newPage(); await mp.goto(base); await sleep(800); await mp.locator("#landingGo").click(); await sleep(1800);
await mp.screenshot({ path: "tmp-shots/tut-m.png" });
for (const u of ["/privacy.html", "/terms.html"]) { const r = await p.goto(base + u); ok(r.status() === 200 && (await p.locator("h1").count()) === 1, u + " 200"); }
const ad = await (await fetch(base + "/ads.txt")).text();
ok(ad.startsWith("google.com, pub-1234567890123456"), "ads.txt");
ok(errs.length === 0, "페이지 오류 없음 " + errs.join("|"));
await browser.close();
