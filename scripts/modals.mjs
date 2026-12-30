import { chromium } from "playwright-core";
const base = process.env.BASE ?? "http://127.0.0.1:3417"; const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", e => errs.push(e.message));
await p.goto(base); await sleep(1500);
for (let i = 0; i < 40; i++) { await p.mouse.click(400, 300); await sleep(30); }
await p.locator("#wishBtn").click(); await p.locator("#wtext").fill("올해는 사랑하는 사람들과 더 많이 웃기를"); await sleep(400);
await p.screenshot({ path: "tmp-shots/modal-wish.png" });
await p.keyboard.press("Escape");
await p.locator("#inviteBtn").click(); await sleep(500); await p.screenshot({ path: "tmp-shots/modal-invite.png" }); await p.keyboard.press("Escape");
await p.locator("#roomBtn").click(); await sleep(500); await p.screenshot({ path: "tmp-shots/modal-rooms.png" }); await p.keyboard.press("Escape");
await p.locator('[data-tab="mem"]').click(); await sleep(300);
await p.screenshot({ path: "tmp-shots/tab-mem.png" });
console.log("errors:", errs.length ? errs : "none"); await browser.close();
