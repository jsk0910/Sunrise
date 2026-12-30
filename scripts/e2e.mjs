// 브라우저 E2E: node scripts/e2e.mjs  (서버가 127.0.0.1:3417 에서 web/dist 를 서빙 중이어야 함)
import { chromium } from "playwright-core";
const base = process.env.BASE ?? "http://127.0.0.1:3417";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
const errs = [];
async function newUser() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(() => localStorage.setItem("sunrise.landing", "1"));
  const p = await ctx.newPage();
  p.on("pageerror", e => errs.push(e.message));
  p.on("console", m => m.type() === "error" && errs.push(m.text()));
  return p;
}
const txt = (p, s) => p.locator(s).first().innerText();

const A = await newUser();
await A.goto(base); await sleep(1500);
ok((await txt(A, "#roomKind")).includes("솔로"), "첫 접속 시 솔로 방으로 입장");
ok(await A.locator("#partyBadge").isHidden(), "솔로는 파티 배지 숨김");

// 클릭 → 보유 빛 증가
for (let i = 0; i < 80; i++) { await A.mouse.click(500, 300); await sleep(25); }
await sleep(1500);
const vault1 = await txt(A, "#vaultTxt");
ok(vault1 !== "0", `클릭하면 보유 빛이 늘어난다 (${vault1})`);
ok(await A.locator("#hint").isHidden(), "첫 클릭 후 안내 문구 숨김");

// 구매: 갈매기(12)
const gull = A.locator('[data-gen="0"]');
ok(await gull.isEnabled(), "갈매기 구매 가능 상태");
await gull.click(); await sleep(500);
ok((await gull.locator('[data-f="count"]').innerText()) === "1", "갈매기 구매 → 보유 1");

// 소망
await A.locator("#wishBtn").click();
await A.locator("#wtext").fill("올해는 가족 모두 건강하기를");
await A.locator('input[value="private"]').check();
await A.locator("#wgo").click(); await sleep(600);
await A.locator('[data-tab="wish"]').click();
ok((await txt(A, "#tab-wish")).includes("올해는 가족 모두 건강하기를") && (await txt(A, "#tab-wish")).includes("나만 보기"), "비공개 소망이 내 소망 벽에 표시");

// 초대
await A.locator("#inviteBtn").click(); await sleep(500);
const code = (await A.locator(".modal .codebox").first().innerText()).trim();
ok(/^[A-Z2-9]{6}$/.test(code), `초대 코드 발급 (${code})`);
await A.keyboard.press("Escape"); await sleep(200);

// 두 번째 사용자 참가 (초대 링크)
const B = await newUser();
await B.goto(`${base}/?join=${code}`); await sleep(2000);
ok(!(await B.locator("#partyBadge").isHidden()), "초대 링크로 참가 → 파티 배지 표시");
ok((await txt(B, "#partyBadge")).includes("×7"), `동시 접속 2명 파티 ×7 (${await txt(B, "#partyBadge")})`);
await sleep(1200);
ok((await txt(A, "#partyBadge")).includes("×7"), "방장 화면에도 파티 보너스 반영");

// B가 공개 소망 작성 → A에게 보이고, A의 비공개는 B에게 안 보임
await B.locator("#wishBtn").click();
await B.locator("#wtext").fill("모두 행복하길");
await B.locator("#wgo").click(); await sleep(600);
await A.locator('[data-tab="wish"]').click();
ok((await txt(A, "#tab-wish")).includes("모두 행복하길"), "다른 멤버의 공개 소망이 실시간으로 보임");
await B.locator('[data-tab="wish"]').click();
ok(!(await txt(B, "#tab-wish")).includes("가족 모두 건강"), "A의 비공개 소망은 B에게 보이지 않음");

// 멤버 탭
await B.locator('[data-tab="mem"]').click();
ok((await B.locator(".member").count()) === 2, "멤버 목록 2명");

// 방 모달
await A.locator("#roomBtn").click(); await sleep(500);
ok((await A.locator(".modal .rowitem").count()) >= 1, "내 방 모달 열림");
await A.keyboard.press("Escape");

// 소망 카드 모달 (보관함)
await A.locator('[data-tab="skin"]').click();
ok((await A.locator('.skinrow').count()) === 4, "별 스킨 4종과 기본 장착 표시");
ok((await txt(A, '#tab-skin')).includes('내 볕 10'), "소망 보상 볕 잔액 실시간 갱신");
ok(await A.locator('[data-skin="gold"]').isDisabled(), "볕 부족 구매 비활성화");
await A.locator('#wishBtn').click();
await A.locator('#wtext').fill('밤바다의 별처럼');
await A.locator('#wgo').click();
await A.waitForFunction(() => document.querySelector('#tab-skin').textContent.includes('내 볕 20'));
await A.locator('[data-skin="gold"]').click();
await A.waitForFunction(() => document.querySelector('[data-skin="gold"]').textContent === '장착');
await A.locator('[data-skin="gold"]').click();
await A.waitForFunction(() => document.querySelector('[data-skin="gold"]').textContent === '장착 중');
ok(true, "별 구매·장착 성공");
await A.locator('#soundToggle').click();
await A.waitForFunction(() => document.querySelector('#soundToggle').getAttribute('aria-pressed') === 'true');
await A.locator('#soundVolume').fill('25');
ok(await A.evaluate(() => localStorage.getItem('sunrise.volume')) === '0.25', "소리 켜기와 음량 저장");
await A.locator('#soundToggle').click();
await A.reload(); await A.waitForSelector('[data-tab="skin"]'); await sleep(1000);
await A.locator('[data-tab="skin"]').click();
ok((await txt(A, '[data-skin="gold"]')) === '장착 중', "새로고침 후 별 장착 유지");
ok(await A.locator('#soundToggle').getAttribute('aria-pressed') === 'false', "음소거 설정 유지");
await A.setViewportSize({width:390,height:844});
ok(await A.locator('[data-skin="basic"]').isVisible(), "모바일 꾸미기 조작 가능");
ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "모바일 가로 넘침 없음");
await A.locator('[data-tab="gen"]').click();
ok(await A.locator('[data-burst]').count() === 3, "버스트 도구 3종 표시");
await A.locator('[data-burst="1"]').click();
await A.waitForFunction(() => document.querySelector('#ritualStatus').textContent.includes('클릭 ×5'));
ok(await A.locator('[data-burst="1"]').isDisabled(), "기원제 사용 후 공용 쿨타임으로 재사용 차단");
await B.locator('[data-tab="gen"]').click();
await B.waitForFunction(() => document.querySelector('#ritualStatus').textContent.includes('클릭 ×5'));
ok(await B.locator('[data-burst="1"]').isDisabled(), "다른 멤버에게 버프·쿨타임 실시간 반영");
await A.emulateMedia({reducedMotion:'reduce'});
await A.screenshot({path:'data/mobile-verification.png'});
await A.evaluate(() => {}); 
console.log("콘솔/페이지 오류:", errs.length ? errs : "없음");
if (errs.length) process.exitCode = 1;
await browser.close();
