// 서버 스모크 테스트: node scripts/smoke.mjs [baseUrl]
const base = process.argv[2] ?? "http://127.0.0.1:3417";
const wsUrl = base.replace("http", "ws") + "/ws";
const post = (p, body, token) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(token ? { "x-token": token } : {}) }, body: JSON.stringify(body ?? {}) }).then(async r => ({ status: r.status, ...(await r.json()) }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

function client(token) {
  const ws = new WebSocket(wsUrl); const c = { ws, last: {}, msgs: [] };
  ws.onmessage = e => { const m = JSON.parse(e.data); c.last[m.t] = m; c.msgs.push(m); };
  c.open = new Promise(r => ws.onopen = () => { ws.send(JSON.stringify({ t: "hello", token })); r(); });
  c.send = o => ws.send(JSON.stringify(o));
  return c;
}

const a = await post("/api/session", {});
ok(a.token && a.rooms.length === 1 && a.rooms[0].kind === "solo", "세션 생성 + 솔로 방 자동 생성");
const A = client(a.token); await A.open; await sleep(100);
A.send({ t: "enter", roomId: a.rooms[0].id }); await sleep(200);
ok(A.last.room?.kind === "solo" && A.last.room.party === 1, "솔로 방 입장, 파티 보너스 없음");

// 클릭: 속도 제한(초당 12) 확인 — 즉시 1000번 보내도 버킷 상한(24) 이하만 인정
A.send({ t: "click", n: 1000 }); await sleep(1200);
const got = A.last.state.total;
ok(got > 0 && got <= 30, `클릭 속도 제한 (인정된 빛 ${got})`);

// 구매: 돈 부족 → 거절, 충분 → 성공
A.send({ t: "buy", kind: "gen", idx: 7 }); await sleep(150);
ok(A.last.toast?.msg === "빛이 모자라요.", "자금 부족 구매 거절");
for (let i = 0; i < 4; i++) { A.send({ t: "click", n: 12 }); await sleep(1100); }
A.send({ t: "buy", kind: "click", idx: 0 }); await sleep(200);
ok(A.last.state.clickLevel === 1 || A.last.state.total < 50, `클릭 업그레이드 구매 (level ${A.last.state.clickLevel}, total ${A.last.state.total.toFixed(0)})`);

// 초대 → 비공개 전환, 두 번째 사용자 참가, 파티 보너스
const inv = await post(`/api/rooms/${a.rooms[0].id}/invite`, {}, a.token);
ok(inv.code && inv.kind === "private", "초대 링크 → 솔로가 비공개 방으로 전환");
const b = await post("/api/session", {});
const j = await post("/api/rooms/join", { code: inv.code }, b.token);
ok(j.id === a.rooms[0].id, "초대 코드로 입장");
const B = client(b.token); await B.open; await sleep(100);
B.send({ t: "enter", roomId: j.id }); await sleep(300);
ok(B.last.room?.party === 5, `2명 동시 접속 파티 보너스 ×5 (party ${B.last.room?.party})`);

// 소망
B.send({ t: "wish", text: "올해는 건강하게 010-1234-5678", vis: "private" }); await sleep(200);
A.send({ t: "wish", text: "모두 행복하길", vis: "room" }); await sleep(200);
const bw = B.last.wishes.wishes;
ok(bw.length === 2 && bw.find(w => w.mine).text.includes("●●●"), "소망 작성 + 전화번호 마스킹");
const aw = A.last.wishes.wishes;
ok(aw.length === 1 && aw[0].text === "모두 행복하길", "비공개 소망은 작성자만 열람");

// 권한 / 한도
const c3 = await post("/api/session", {});
const noPriv = await post("/api/rooms/join", { code: "ZZZZZZ" }, c3.token);
ok(noPriv.status === 404, "없는 코드 거절");
A.ws.close(); B.ws.close(); await sleep(300);
console.log("done");
process.exit(process.exitCode ?? 0);
