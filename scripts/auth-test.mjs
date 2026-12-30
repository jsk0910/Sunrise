// 인증 흐름 테스트 (DEV_AUTH=1 로 띄운 서버 필요): BASE=http://127.0.0.1:3419 node scripts/auth-test.mjs
const base = process.env.BASE ?? "http://127.0.0.1:3419";
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const j = async (path, { token, body, method } = {}) => {
  const r = await fetch(base + path, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { "content-type": "application/json", ...(token ? { "x-token": token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, loc: r.headers.get("location") };
};
const guest = async () => (await j("/api/session", { body: {} })).data;

async function play(token, roomId, wish) {
  const ws = new WebSocket(base.replace("http", "ws") + "/ws");
  await new Promise(r => ws.onopen = r);
  ws.send(JSON.stringify({ t: "hello", token })); await sleep(100);
  ws.send(JSON.stringify({ t: "enter", roomId })); await sleep(200);
  ws.send(JSON.stringify({ t: "click", n: 10 })); await sleep(300);
  if (wish) { ws.send(JSON.stringify({ t: "wish", text: wish, vis: "private" })); await sleep(300); }
  ws.close(); await sleep(300);
}
// dev 제공자로 로그인 시도. 최종 리다이렉트 위치를 돌려준다.
async function devLogin(token, name) {
  const s = await j("/api/auth/dev/start", { token, body: {} });
  if (s.status !== 200) return { startStatus: s.status };
  const state = new URL(s.data.url).searchParams.get("state");
  const page = await j(`/api/auth/dev/authorize?state=${state}`);
  if (page.status !== 200 || !String(page.data).includes("개발용 로그인")) return { page: page.status };
  const c1 = await j(`/api/auth/dev/callback?state=${state}&name=${name}`);
  const c2 = await j(c1.loc);
  return { loc: c2.loc, state };
}
const exchange = async loc => { const code = new URL(loc, base).searchParams.get("auth"); return { code, res: await j("/api/auth/exchange", { body: { code } }) }; };

// 0. 제공자 목록
const pv = (await j("/api/auth/providers")).data.providers;
ok(pv.length === 1 && pv[0].id === "dev", "설정된 제공자만 노출 (dev 만)");
const g404 = await j("/api/auth/google/start", { token: (await guest()).token, body: {} });
ok(g404.status === 404, "설정 안 된 제공자(google) 시작은 404");

// 1. 비회원 → 소셜 연결(승격): 같은 계정 유지
const A = await guest();
await play(A.token, A.rooms[0].id, "앨리스의 소망");
ok((await j("/api/auth/me", { token: A.token })).data.guest === true, "처음엔 비회원");
let r = await devLogin(A.token, "alice");
ok(r.loc?.startsWith("/?auth="), "로그인 후 /?auth= 로 리다이렉트 (토큰 노출 없음)");
let ex = await exchange(r.loc);
ok(ex.res.data.token === A.token && /연결했어요/.test(ex.res.data.notice), `비회원 계정에 연결 (${ex.res.data.notice})`);
const me1 = (await j("/api/auth/me", { token: A.token })).data;
ok(me1.guest === false && me1.identities[0].provider === "dev", "연결 후 guest=false");
ok((await j("/api/auth/exchange", { body: { code: ex.code } })).status === 400, "교환 코드는 일회용");
ok((await fetch(base + `/api/auth/dev/callback-final?state=${r.state}&code=dev:alice`, { redirect: "manual" })).headers.get("location")?.includes("authError"), "사용한 state 재사용 거부");

// 2. 다른 기기: 비어 있는 비회원 → 기존 계정으로 로그인 (빈 계정은 삭제)
const B = await guest();
r = await devLogin(B.token, "alice"); ex = await exchange(r.loc);
ok(ex.res.data.token === A.token && ex.res.data.notice === "로그인했어요.", `새 기기에서 기존 계정으로 로그인 (${ex.res.data.notice})`);
ok((await j("/api/me", { token: B.token })).status === 401, "비어 있던 비회원 계정은 정리됨");
const rooms1 = (await j("/api/me", { token: A.token })).data.rooms;
ok(rooms1.length === 1, `빈 방은 합쳐지지 않음 (방 ${rooms1.length}개)`);

// 3. 기록이 있는 비회원 → 기존 계정으로 로그인하면 기록 병합
const C = await guest();
await play(C.token, C.rooms[0].id, "씨의 소망");
r = await devLogin(C.token, "alice"); ex = await exchange(r.loc);
ok(/합쳤어요/.test(ex.res.data.notice), `기록 있는 비회원은 병합 (${ex.res.data.notice})`);
const mine = (await j("/api/me", { token: A.token })).data.rooms;
ok(mine.length === 2, `병합 후 방 2개 (${mine.length})`);
const wishes = (await j("/api/wishes", { token: A.token })).data.wishes.map(w => w.text);
ok(wishes.includes("씨의 소망") && wishes.includes("앨리스의 소망"), "비공개 소망도 모두 보존");
ok((await j("/api/me", { token: C.token })).status === 401, "병합된 비회원 토큰은 무효");

// 4. 이미 소셜 계정인 사용자가 다른 계정에 묶인 신원으로 로그인 시도 → 거부
const D = await guest(); r = await devLogin(D.token, "bob"); ex = await exchange(r.loc);
ok(!!ex.res.data.token && ex.res.data.token === D.token, "bob 계정 생성/연결");
r = await devLogin(A.token, "bob");
ok(r.loc?.includes("authError"), "이미 다른 계정에 묶인 신원은 거부");

// 5. 잘못된 요청
ok((await j("/api/auth/exchange", { body: { code: "nope" } })).status === 400, "없는 교환 코드 거부");
const bad = await fetch(base + "/api/auth/dev/callback-final?state=zzz&code=dev:x", { redirect: "manual" });
ok(bad.headers.get("location")?.includes("authError"), "알 수 없는 state 거부");
ok((await j("/api/auth/dev/start", { body: {} })).status === 401, "토큰 없이 start 불가");

// 6. 모든 기기 로그아웃
ok((await j("/api/auth/logout-all", { token: (await guest()).token, body: {} })).status === 400, "비회원은 전체 로그아웃 불가");
ok((await j("/api/auth/logout-all", { token: D.token, body: {} })).status === 200, "전체 로그아웃(토큰 회전)");
ok((await j("/api/me", { token: D.token })).status === 401, "이전 토큰은 무효");
r = await devLogin((await guest()).token, "bob"); ex = await exchange(r.loc);
ok(ex.res.data.token && ex.res.data.token !== D.token, "다시 로그인하면 새 토큰 발급");

// 7. 계정 삭제
ok((await j("/api/auth/delete", { token: A.token, body: { confirm: "no" } })).status === 400, "확인 문구 틀리면 삭제 거부");
ok((await j("/api/auth/delete", { token: A.token, body: { confirm: "삭제" } })).status === 200, "계정 삭제");
ok((await j("/api/me", { token: A.token })).status === 401, "삭제된 계정 토큰 무효");
r = await devLogin((await guest()).token, "alice"); ex = await exchange(r.loc);
ok(/연결했어요/.test(ex.res.data.notice), "삭제 후 같은 신원으로 새 계정 생성 가능");
console.log(fails ? `\n${fails}개 실패` : "\n모두 통과"); process.exit(process.exitCode ?? 0);
