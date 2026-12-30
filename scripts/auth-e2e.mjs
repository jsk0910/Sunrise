import { chromium } from "playwright-core";
const base = process.env.BASE ?? "http://127.0.0.1:3419"; const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const errs = [];
const mk = async (w = 1280, h = 800) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); await ctx.addInitScript(() => localStorage.setItem("sunrise.landing", "1")); const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message)); return p; };
async function devLogin(p, name) {
  await p.locator("#accountBtn").click(); await sleep(400);
  await p.locator('[data-sso="dev"]').click();
  await p.waitForURL(/dev\/authorize/); await p.locator('input[name="name"]').fill(name);
  await p.locator("button").click(); await p.waitForURL(url => !url.pathname.startsWith("/api/")); await sleep(1500);
}
const A = await mk();
await A.goto(base); await sleep(1500);
ok(await A.locator("#accountBtn.guest").count() === 1, "비회원은 계정 버튼에 안내 점 표시");
await A.locator("#accountBtn").click(); await sleep(400);
const t1 = await A.locator(".modal").innerText();
ok(t1.includes("비회원으로 플레이 중") && t1.includes("Dev로 계속하기"), "계정 모달: 비회원 상태와 로그인 버튼");
await A.screenshot({ path: "tmp-shots/acct-guest.png" });
await A.keyboard.press("Escape");
const nickBefore = await A.locator("#roomName").innerText();
await devLogin(A, "alice");
ok(new URL(A.url()).search === "", `돌아온 뒤 URL 정리됨 (${A.url()})`);
ok((await A.locator(".toasts").innerText()).includes("연결했어요"), "연결 안내 토스트");
ok(await A.locator("#accountBtn.guest").count() === 0, "연결 후 안내 점 사라짐");
ok(await A.locator("#roomName").innerText() === nickBefore, "같은 방/기록 유지");
await A.locator("#accountBtn").click(); await sleep(400);
ok((await A.locator(".modal").innerText()).includes("소셜 계정으로 연결됨"), "계정 모달: 연결됨");
await A.screenshot({ path: "tmp-shots/acct-linked.png" });
// 삭제 버튼은 확인 문구 전엔 비활성
ok(await A.locator("#del").isDisabled(), "삭제 버튼은 확인 문구 입력 전 비활성");
await A.locator("#delc").fill("삭제"); ok(await A.locator("#del").isEnabled(), "확인 문구 입력하면 활성");
await A.keyboard.press("Escape");

// 다른 기기
const B = await mk(390, 844);
await B.goto(base); await sleep(1500);
const nickB = await B.locator("#roomName").innerText();
await devLogin(B, "alice");
ok((await B.locator(".toasts").innerText()).includes("로그인했어요"), "다른 기기에서 같은 계정으로 로그인");
ok(await B.locator("#roomName").innerText() === nickBefore && nickB !== nickBefore, "기존 계정의 방으로 입장 (다른 기기의 새 방이 아님)");
await B.screenshot({ path: "tmp-shots/acct-mobile.png" });
// 로그아웃 → 새 비회원
await B.locator("#accountBtn").click(); await sleep(400);
await B.locator("#lo").click(); await sleep(2000);
ok(await B.locator("#accountBtn.guest").count() === 1, "로그아웃하면 새 비회원으로 시작");
ok(await B.locator("#roomName").innerText() !== nickBefore, "이전 계정의 방은 보이지 않음");
// 취소/오류 표시
await B.goto(base + "/?authError=" + encodeURIComponent("로그인을 취소했어요.")); await sleep(1200);
ok((await B.locator(".toasts").innerText()).includes("취소"), "오류 메시지 토스트");
ok(new URL(B.url()).search === "", "오류 후 URL 정리");
console.log("콘솔/페이지 오류:", errs.length ? errs : "없음"); if (errs.length) process.exitCode = 1;
await browser.close();
