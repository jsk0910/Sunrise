import {
  BURSTS, STAR_SKINS, burstCost,
  CLICK_UPGRADES,
  GENERATORS,
  MAX_MEMBERS,
  SCENE_MILESTONES,
  SOLO_DISCOUNT,
  TARGET,
  WISH_DAILY_LIMIT,
  WISH_MAX_LEN,
  genCost,
  milestoneMult,
  sceneProgress,
} from "../../shared/config";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import { CLICK_ICONS, GEN_ICONS, icon } from "./icons";
import { Scene } from "./scene";
import { sound } from "./sound";
import { CARD_THEMES, drawCompletionCard } from "./share-card";
import { handleAuthReturn, initAuth } from "./auth";
import { supportLine, supportCompact, adSlot, fillAds } from "./support";
import { showLanding, runTutorial } from "./onboard";

// ---------- 유틸 ----------
const $ = <T extends HTMLElement = HTMLElement>(sel: string, el: ParentNode = document) => el.querySelector(sel) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function fmt(n: number): string {
  if (!isFinite(n)) return "0";
  n = Math.floor(n);
  if (n < 1_000) return String(n);
  const units = ["K", "M", "B"];
  let unit = Math.min(2, Math.floor(Math.log10(n) / 3) - 1);
  let scaled = Number((n / 1000 ** (unit + 1)).toFixed(1));
  // Carry rounded boundaries: 999,950 becomes 1M rather than 1000K.
  if (scaled >= 1000 && unit < 2) {
    unit++;
    scaled = Number((n / 1000 ** (unit + 1)).toFixed(1));
  }
  return scaled + units[unit];
}
const fmtRate = (r: number) => (r < 10 ? String(Number(r.toFixed(1))) : fmt(r));

function durationText(ms: number) {
  const m = Math.max(1, Math.round(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  return [d ? `${d}일` : "", h ? `${h}시간` : "", !d ? `${mm}분` : ""].filter(Boolean).join(" ");
}

// ---------- 상태 ----------
interface RoomMsg {
  burstUntil: number;
  cooldowns: Record<string, number>;
  now: number;
  id: string;
  code: string;
  name: string;
  kind: "solo" | "private" | "public";
  buyMode: "anyone" | "owner";
  status: "active" | "archived";
  isOwner: boolean;
  isMember: boolean;
  createdAt: number;
  finishedAt: number | null;
  members: { id: string; nickname: string; online: boolean; contrib: number; owner: boolean }[];
  wishes: Wish[];
  vault: number;
  total: number;
  counts: number[];
  clickLevel: number;
  online: number;
  rate: number;
  clickValue: number;
  party: number;
}
interface Wish { id: number; mine: boolean; nickname: string; text: string; vis: "room" | "private"; at: number }

let token = localStorage.getItem("sunrise.token") ?? "";
let me: { id: string; nickname: string; sun: number; tutorialDone?: boolean } = { id: "", nickname: "", sun: 0 };
let profile = { sun: 0, owned: ["basic"], equipped: "basic" };
let serverOffset = 0;
const serverNow = () => Date.now() + serverOffset;
let room: RoomMsg | null = null;
let stateAt = Date.now();
let pendingClicks = 0;
let localGain = 0;
let lastMilestone = -1;
let ws: WebSocket | null = null;
let wsReady = false;
let currentRoomId = localStorage.getItem("sunrise.room") ?? "";
let endingDismissed = false;
let tab = "gen";
let hintGone = false;

const canvas = $("#scene") as HTMLCanvasElement;
const scene = new Scene(canvas);

// ---------- API ----------
async function api<T = any>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: { "content-type": "application/json", "x-token": token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? "요청에 실패했어요."), { data: j });
  return j as T;
}

// ---------- 뼈대 ----------
const app = $("#app");
app.innerHTML = `
  <div class="top">
    <button class="glass roombtn" id="roomBtn" aria-label="방 메뉴 열기">
      <span class="tile" id="roomIcon"></span>
      <span class="txt"><img class="brand-logo" src="/images/sunrise-2026-logo.png" alt="Sunrise 2026"><div class="nm" id="roomName">…</div><div class="sub"><span id="roomKind"></span><span id="roomOnline"></span><span class="badge party" id="partyBadge" hidden></span></div></span>
    </button>
    <div class="glass gauge" aria-live="polite">
      <div class="row"><span>목표 달성 <b id="pct" class="num">0%</b></span><span class="num" id="totalTxt"></span></div>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" id="bar">
        <div class="fill" id="barFill"></div>
        ${[10, 25, 50, 75, 90].map((p) => `<i class="tick" data-at="${p}" style="left:${p}%"></i>`).join("")}
        <div class="thumb night" id="thumb">${icon("moon", 15)}</div>
      </div>
      <div class="row"><span class="ms" id="msName"></span><span class="num" id="rateTxt"></span></div>
    </div>
    <button class="glass act" id="inviteBtn" aria-label="친구 초대">${icon("userplus", 20)}<span>초대</span></button>
    <button class="glass act" id="shareCardBtn" aria-label="일출 완료 카드 공유" hidden>${icon("share", 20)}<span>완료 카드</span></button>
    <button class="glass act pri" id="wishBtn" aria-label="소망 쓰기">${icon("pen", 20)}<span>소망 쓰기</span></button>
  </div>
  <div class="hint" id="hint">${icon("tap", 18)}화면을 눌러 빛을 모아 보세요</div>
  <div class="glass vault"><span class="tile">${icon("sun", 24)}</span><div><div class="big num" id="vaultTxt">0</div><div class="sm">보유 빛 · 클릭당 <span class="num" id="cvTxt">1</span></div></div></div>
  <aside class="glass panel" id="panel">
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="gen" aria-selected="true">${icon("boat", 18)}도구</button>
      <button role="tab" data-tab="click" aria-selected="false">${icon("tap", 18)}클릭</button>
      <button role="tab" data-tab="wish" aria-selected="false">${icon("mail", 18)}소망</button>
      <button role="tab" data-tab="mem" aria-selected="false">${icon("users", 18)}멤버</button>
      <button role="tab" data-tab="skin" aria-selected="false">${icon("spark", 18)}꾸미기</button>
    </div>
    <div class="tabbody on" id="tab-gen"></div>
    <div class="tabbody" id="tab-click"></div>
    <div class="tabbody" id="tab-wish"></div>
    <div class="tabbody" id="tab-mem"></div>
    <div class="tabbody" id="tab-skin"></div>
  </aside>
  <div class="toasts" id="toasts" aria-live="polite"></div>
  <div id="endingHost"></div>
`;

// ---------- 토스트 / 모달 ----------
function toast(msg: string, cls = "", ic = "spark") {
  const d = document.createElement("div");
  d.className = "toast " + cls;
  d.innerHTML = `<span class="tile">${icon(ic, 20)}</span><div>${msg}</div>`;
  $("#toasts").appendChild(d);
  setTimeout(() => d.remove(), 3700);
}

function modal(html: string, mount?: (el: HTMLElement, close: () => void) => void) {
  const bg = document.createElement("div");
  bg.className = "modalbg";
  bg.innerHTML = `<div class="glass modal" role="dialog" aria-modal="true"><button class="x" aria-label="닫기">${icon("x", 22)}</button>${html}</div>`;
  const close = () => bg.remove();
  bg.addEventListener("pointerdown", (e) => { if (e.target === bg) close(); });
  $(".x", bg).addEventListener("click", close);
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); removeEventListener("keydown", onKey); } };
  addEventListener("keydown", onKey);
  document.body.appendChild(bg);
  mount?.($(".modal", bg), close);
  fillAds(bg);
  return close;
}

// ---------- 웹소켓 ----------
function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    wsReady = true;
    ws!.send(JSON.stringify({ t: "hello", token }));
    if (currentRoomId) ws!.send(JSON.stringify({ t: "enter", roomId: currentRoomId }));
  };
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => {
    wsReady = false;
    setTimeout(connect, 1500);
  };
}
const wsend = (o: unknown) => wsReady && ws!.send(JSON.stringify(o));

function onMsg(m: any) {
  switch (m.t) {
    case "profile":
      profile = m;
      me.sun = m.sun;
      scene.skin = m.equipped;
      renderSkins();
      break;
    case "skinChanged":
      sound.play("equip");
      toast(m.action === "buy" ? "별을 구매했어요. 장착해 보세요." : "별을 장착했어요.");
      break;
    case "purchased": sound.play("purchase"); break;
    case "burst":
      if (m.roomId !== room?.id) break;
      scene.toolBurst(m.id);
      sound.play(m.id);
      toast(esc(BURSTS.find(b => b.id === m.id)?.name ?? "버스트") + "을 사용했어요.");
      break;
    case "welcome":
      me = m.user;
      break;
    case "room": {
      const first = !room || room.id !== m.id;
      room = m as RoomMsg;
      serverOffset = m.now - Date.now();
      stateAt = Date.now();
      localGain = 0;
      if (first) {
        endingDismissed = false;
        lastMilestone = milestoneIndex();
        buildShop();
        scene.setWishes(room.wishes.map((w) => ({ text: w.text, mine: w.mine, priv: w.vis === "private" })));
      }
      localStorage.setItem("sunrise.room", room.id);
      currentRoomId = room.id;
      renderAll();
      break;
    }
    case "state":
      if (!room) break;
      Object.assign(room, m);
      serverOffset = m.now - Date.now();
      stateAt = Date.now();
      localGain = pendingClicks * room.clickValue;
      checkMilestone();
      renderState();
      break;
    case "wishes":
      if (room) {
        room.wishes = m.wishes;
        renderWishes();
        scene.setWishes(room.wishes.map((w) => ({ text: w.text, mine: w.mine, priv: w.vis === "private" })));
      }
      break;
    case "sunrise":
      sound.play("sunrise");
      endingDismissed = false;
      toast("<b>해가 떠올랐어요!</b>", "ms", "sun");
      break;
    case "toast":
      toast(esc(m.msg));
      break;
    case "err":
      toast(esc(m.msg));
      if (String(m.msg).includes("방을 찾을 수")) { currentRoomId = ""; localStorage.removeItem("sunrise.room"); void enterDefault(); }
      break;
  }
}

// ---------- 렌더 ----------
function liveVault() {
  if (!room) return 0;
  if (room.status === "archived") return room.vault;
  return room.vault + (room.rate * (Date.now() - stateAt)) / 1000 + localGain;
}
function liveTotal() {
  if (!room) return 0;
  if (room.status === "archived") return TARGET;
  return room.total + (room.rate * (Date.now() - stateAt)) / 1000 + localGain;
}
function milestoneIndex() {
  if (!room) return 0;
  const v = sceneProgress(liveTotal());
  let idx = 0;
  SCENE_MILESTONES.forEach((m, i) => { if (v >= m.at) idx = i; });
  return idx;
}
function checkMilestone() {
  const i = milestoneIndex();
  if (i > lastMilestone) {
    lastMilestone = i;
    const m = SCENE_MILESTONES[i];
    if (i < SCENE_MILESTONES.length - 1) toast(`<b>${esc(m.title)}</b><small>보상 · ${esc(m.reward)}</small>`, "ms", "spark");
  }
}

const KIND_LABEL = { solo: "솔로", private: "비공개", public: "공개" } as const;

function renderAll() {
  if (!room) return;
  $("#roomName").textContent = room.name;
  $("#roomKind").textContent = room.status === "archived" ? "구경 모드" : KIND_LABEL[room.kind];
  $("#roomIcon").innerHTML = icon(room.status === "archived" ? "sun" : room.kind === "solo" ? "user" : room.kind === "private" ? "lock" : "users", 20);
  $("#inviteBtn").hidden = !room.isMember || room.status !== "active";
  $("#shareCardBtn").hidden = room.status !== "archived";
  $("#wishBtn").hidden = !room.isMember || room.status !== "active";
  $("#hint").hidden = hintGone || !(room.status === "active" && room.isMember);
  // 일출이 끝난 방에는 살 것이 없으니 도구/클릭 탭을 숨기고 소망 탭을 보여 준다.
  const arch = room.status === "archived";
  document.querySelectorAll<HTMLElement>('[data-tab="gen"],[data-tab="click"]').forEach((b) => (b.hidden = arch));
  if (arch && (tab === "gen" || tab === "click")) selectTab("wish");
  else if (!arch && !document.querySelector(".tabs button[aria-selected='true']:not([hidden])")) selectTab("gen");
  renderState();
  renderWishes();
  renderMembers();
  renderEnding();
}

function pctText(r: number, done: boolean): string {
  if (done) return "100%";
  if (r <= 0) return "0%";
  if (r < 0.01) return "<0.01%";
  if (r < 1) return r.toFixed(2) + "%";
  if (r < 10) return r.toFixed(1) + "%";
  return Math.floor(r) + "%";
}

function renderState() {
  if (!room) return;
  const total = liveTotal();
  const v = sceneProgress(total);
  // 숫자와 게이지는 실제 목표 대비 비율. 장면(달/새벽/해)만 로그 스케일 v 를 쓴다.
  const real = room.status === "archived" ? 100 : Math.min(99.99, (total / TARGET) * 100);
  const pct = real;
  $("#pct").textContent = pctText(real, room.status === "archived");
  $("#barFill").style.width = pct + "%";
  const th = $("#thumb");
  th.style.left = pct + "%";
  const night = v < 0.5;
  if (th.classList.contains("night") !== night) {
    th.classList.toggle("night", night);
    th.innerHTML = icon(night ? "moon" : "sun", 15);
  }
  document.querySelectorAll<HTMLElement>(".bar .tick").forEach((t) => t.classList.toggle("on", pct >= +t.dataset.at!));
  $("#bar").setAttribute("aria-valuenow", pct.toFixed(2));
  $("#totalTxt").textContent = `${fmt(total)} / ${fmt(TARGET)}`;
  $("#msName").textContent = SCENE_MILESTONES[milestoneIndex()].title;
  $("#rateTxt").textContent = room.status === "active" ? `초당 +${fmtRate(room.rate)}` : "";
  $("#roomOnline").textContent = `· ${room.online}명 접속`;
  const pb = $("#partyBadge");
  pb.hidden = !(room.party > 1);
  pb.textContent = `파티 ×${+room.party.toFixed(1)}`;
  $("#cvTxt").textContent = fmt(room.clickValue);
  scene.input = { progress: v, counts: room.counts, ended: room.status === "archived" };
  updateShop();
}

function renderLive() {
  if (!room) return;
  $("#vaultTxt").textContent = fmt(liveVault());
  const total = liveTotal();
  $("#totalTxt").textContent = `${fmt(total)} / ${fmt(TARGET)}`;
  scene.input.progress = sceneProgress(total);
}

// --- 상점 ---
function buildShop() {
  const row = (attr: string, i: number, ic: string, name: string, desc: string) =>
    `<button class="item" ${attr}="${i}"><i class="fillbar"></i><span class="ico">${icon(ic, 24)}</span><span class="mid"><span class="t">${esc(name)}</span><span class="d">${desc}</span></span><span class="end"><span class="c num"><span data-f="cost"></span><span class="currency">빛</span></span><span class="n num" data-f="count"></span></span></button>`;
  $("#tab-gen").innerHTML =
    `<p class="note">도구는 접속하지 않아도 빛을 만들어요 (마지막 접속 후 최대 12시간). 쓴 만큼 목표 달성도 줄어들어요. 83억을 보유한 순간 해가 떠올라요.</p>` +
    GENERATORS.map((g, i) => row("data-gen", i, GEN_ICONS[i], g.name, `${esc(g.blurb)} · <span data-f="rate"></span>`)).join("");
  $("#tab-gen").insertAdjacentHTML("beforeend", `<div class="sect">함께 밝히는 순간 · 버스트</div><p class="note">방 금고를 사용해요. 충전 시간은 방 전체가 공유해요.</p><div id="ritualStatus" class="note" role="status"></div>` + BURSTS.map((b, i) => row("data-burst", i, b.icon, b.name, `${b.blurb}<br><span data-f="ready"></span>`)).join(""));
  $("#tab-click").innerHTML =
    `<p class="note">클릭 업그레이드는 순서대로 열려요. 방 전원의 클릭에 적용돼요.</p>` +
    CLICK_UPGRADES.map((u, i) => row("data-click", i, CLICK_ICONS[i], u.name, (u.kind === "add" ? `클릭 기본값 +${u.value}` : `클릭 ×${u.value}`) + (u.ratePct ? ` · 클릭마다 초당 생산의 +${Math.round(u.ratePct * 100)}%` : ""))).join("");
}

function setItem(b: HTMLButtonElement, opts: { cost: number; vault: number; canBuy: boolean; label?: string; done?: boolean; locked?: boolean }) {
  const afford = opts.vault >= opts.cost;
  const can = opts.canBuy && afford && !opts.done && !opts.locked;
  b.disabled = !can;
  b.classList.toggle("can", can);
  b.classList.toggle("done", !!opts.done);
  b.classList.toggle("locked", !!opts.locked);
  const fb = $(".fillbar", b);
  fb.style.width = opts.done || opts.locked ? "0%" : Math.min(100, (opts.vault / opts.cost) * 100) + "%";
  $('[data-f="cost"]', b).textContent = opts.done ? "완료" : fmt(opts.cost);
  $(".currency", b).hidden = !!opts.done;
  $(".c", b).title = opts.done ? "구매 완료" : `가격 ${Math.ceil(opts.cost).toLocaleString("ko-KR")} 빛`;
}

function updateShop() {
  if (!room) return;
  const e = { counts: room.counts, clickLevel: room.clickLevel, solo: room.kind === "solo" };
  const v = liveVault();
  const canBuy = room.isMember && room.status === "active" && (room.buyMode === "anyone" || room.isOwner);
  const ritualLeft = Math.max(0, room.burstUntil - serverNow());
  $("#ritualStatus").textContent = ritualLeft > 0 ? `일출 기원제 · 클릭 ×5 · ${Math.ceil(ritualLeft / 1000)}초 남음` : "";
  document.querySelectorAll<HTMLButtonElement>("[data-burst]").forEach(b => {
    const tool = BURSTS[+b.dataset.burst!];
    const cost = burstCost(tool.id, room!.vault, room!.clickLevel);
    const left = Math.max(0, (room!.cooldowns[tool.id] ?? 0) - serverNow());
    const locked = tool.id !== "ritual" && room!.vault < 10_000;
    $('[data-f="ready"]', b).textContent = left ? `충전 ${Math.ceil(left / 60000)}분 남음` : locked ? "보유 빛 10K부터" : `충전 완료 · 재사용 ${tool.cooldown / 60000}분`;
    setItem(b, {cost, vault: room!.vault, canBuy, locked: locked || left > 0});
  });
  document.querySelectorAll<HTMLButtonElement>("[data-gen]").forEach((b) => {
    const i = +b.dataset.gen!;
    $('[data-f="count"]', b).textContent = String(room!.counts[i]);
    const per = GENERATORS[i].rate * milestoneMult(room!.counts[i] || 1) * 0.4;
    $('[data-f="rate"]', b).textContent = `개당 +${fmtRate(per)}/초`;
    setItem(b, { cost: genCost(e, i), vault: v, canBuy });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-click]").forEach((b) => {
    const i = +b.dataset.click!;
    const done = i < room!.clickLevel;
    const next = i === room!.clickLevel;
    $('[data-f="count"]', b).textContent = done ? "✓" : next ? "" : "잠김";
    setItem(b, { cost: CLICK_UPGRADES[i].cost, vault: v, canBuy, done, locked: !done && !next });
  });
}

function renderWishes() {
  if (!room) return;
  const el = $("#tab-wish");
  const list = room.wishes.length
    ? room.wishes.map((w) => `<div class="wish ${w.mine ? "mine" : ""}">${esc(w.text)}<small>${w.vis === "private" ? icon("lock", 13) + "나만 보기 · " : ""}${esc(w.mine ? "나" : w.nickname)}</small></div>`).join("")
    : `<div class="empty">${icon("mail", 34)}<div>아직 소망이 없어요.<br>첫 소망을 걸어 볼까요?</div></div>`;
  el.innerHTML =
    `<p class="note">방 멤버끼리 공유되는 소망 벽이에요. 잠금 표시가 있는 소망은 나만 볼 수 있고, 해가 뜨면 내 화면의 태양에만 붙어요.</p>` +
    (room.isMember && room.status === "active" ? `<button class="btn pri block" data-act="wish" style="margin-bottom:12px">${icon("pen", 18)}소망 쓰기</button>` : "") +
    list;
}

function renderMembers() {
  if (!room) return;
  const el = $("#tab-mem");
  el.innerHTML =
    `<p class="note">${room.members.length}/${MAX_MEMBERS}명 · 기여한 빛 순서예요.${room.kind === "solo" ? " 초대 버튼으로 사람을 불러 파티 보너스를 받아 보세요." : ""}</p>` +
    room.members
      .map((m) => `<div class="member"><span class="nm"><span class="dot ${m.online ? "on" : ""}" title="${m.online ? "접속 중" : "오프라인"}"></span><span class="tx">${esc(m.nickname)}</span>${m.owner ? `<span class="crown" title="방장">${icon("crown", 15)}</span>` : ""}</span><span class="num">${fmt(m.contrib)}</span></div>`)
      .join("") +
    (room.isOwner && room.status === "active"
      ? `<div class="sect">방 설정</div>
         <div class="field"><select id="buyMode" aria-label="구매 권한"><option value="anyone" ${room.buyMode === "anyone" ? "selected" : ""}>구매 권한: 누구나</option><option value="owner" ${room.buyMode === "owner" ? "selected" : ""}>구매 권한: 방장만</option></select></div>
         ${room.kind !== "solo" ? `<div class="field"><select id="roomKindSel" aria-label="공개 범위"><option value="private" ${room.kind === "private" ? "selected" : ""}>비공개 (코드로만 입장)</option><option value="public" ${room.kind === "public" ? "selected" : ""}>공개 (목록에 노출)</option></select></div>` : ""}`
      : "");
  const bm = $("#buyMode", el) as HTMLSelectElement | null;
  bm?.addEventListener("change", () => api(`/api/rooms/${room!.id}/settings`, { buyMode: bm.value }).catch((e) => toast(esc(e.message))));
  const ks = $("#roomKindSel", el) as HTMLSelectElement | null;
  ks?.addEventListener("change", () => api(`/api/rooms/${room!.id}/settings`, { kind: ks.value }).catch((e) => toast(esc(e.message))));
}

// ---------- 엔딩 ----------
function renderEnding() {
  const host = $("#endingHost");
  document.body.classList.toggle("ending-on", !!room && room.status === "archived" && !endingDismissed);
  if (!room || room.status !== "archived" || endingDismissed) {
    host.innerHTML = "";
    delete host.dataset.key;
    return;
  }
  const dur = room.finishedAt ? durationText(room.finishedAt - room.createdAt) : "";
  const top = room.members.filter((m) => m.contrib > 0).slice(0, 3).map((m, i) => `<span class="rank"><i>${i + 1}</i>${esc(m.nickname)} <span class="num">${fmt(m.contrib)}</span></span>`).join("");
  const html = `
    <div class="glass ending" role="status">
      <div class="sunmark">${icon("sun", 28)}</div>
      <h1>해가 떠올랐어요</h1>
      <p><b>${esc(room.name)}</b>${room.isMember ? "" : " · 구경 모드"}</p>
      <p>${dur ? `${esc(dur)} 만에 ` : ""}${fmt(TARGET)}의 빛을 모았어요.<br>태양에 붙은 소망들은 끌어서 돌려 볼 수 있어요.</p>
      ${top ? `<p>${top}</p>` : "<span></span>"}
      ${supportLine()}
      ${adSlot()}
      <div class="acts">
        <button class="btn pri" data-act="quick">${icon("share", 18)}바로 공유</button>
        <button class="btn" data-act="x" aria-label="X에 올리기">${icon("share", 18)}X에 올리기</button>
        <button class="btn" data-act="card">${icon("pen", 18)}카드 꾸미기</button>
        <button class="btn" data-act="rooms">${icon("home", 18)}내 방 / 새 방</button>
        <button class="btn" data-act="dismiss">${icon("eye", 18)}장면 보기</button>
      </div>
    </div>`;
  if (host.dataset.key === html) return; // 같은 내용이면 다시 그리지 않는다(광고 재요청 방지)
  host.dataset.key = html;
  host.innerHTML = html;
  fillAds(host);
}

// ---------- 소망 카드 ----------
/** 카드를 꾸미지 않고 한 번에 공유한다. 소망·닉네임은 넣지 않는 기본 카드(공개해도 안전). */
async function quickShareCard(btn?: HTMLButtonElement, mode: "share" | "x" = "share") {
  if (!room || room.status !== "archived") return;
  const r = room;
  const label = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.textContent = "카드 만드는 중…"; }
  try {
    await document.fonts.ready;
    const canvas = document.createElement("canvas");
    canvas.width = 1080; canvas.height = 1350;
    drawCompletionCard(canvas, {
      roomName: r.name, finishedAt: r.finishedAt ?? r.createdAt,
      duration: r.finishedAt ? durationText(r.finishedAt - r.createdAt) : "",
      members: r.members.length, light: fmt(TARGET), skin: profile.equipped,
    });
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("이미지를 만들지 못했어요.");
    const file = new File([blob], "Sunrise-2026-card.png", { type: "image/png" });
    const text = `${r.name}에서 함께 해를 띄웠어요 · Sunrise 2026 ${location.origin}`;
    if (mode === "share" && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Sunrise 2026 · 일출 완료", text });
      } catch (e) {
        if ((e as DOMException).name !== "AbortError") throw e;
      }
    } else {
      // 파일 공유를 지원하지 않는 브라우저(대부분의 PC): 이미지를 저장하고 게시글용 문구·링크를 복사한다.
      const url = URL.createObjectURL(file), a = document.createElement("a");
      a.download = file.name; a.href = url; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (mode === "x") {
        // X 는 웹 링크로 이미지를 첨부할 수 없다: 카드는 저장해 두고, 문구·링크가 채워진 작성 화면을 연다.
        const u = new URL("https://twitter.com/intent/tweet");
        u.searchParams.set("text", `${r.name}에서 함께 해를 띄웠어요 · Sunrise 2026`);
        u.searchParams.set("url", location.origin);
        window.open(u.toString(), "_blank", "noopener,noreferrer");
        toast("카드를 저장했어요. X 작성 화면에서 저장한 이미지를 첨부해 주세요.", "", "check");
      } else {
        try { await navigator.clipboard.writeText(text); toast("카드를 저장했고 게시글 문구와 링크를 복사했어요. SNS에 붙여 넣어 올려 보세요.", "", "check"); }
        catch { toast("카드를 저장했어요. SNS에 이미지를 올려 주세요.", "", "check"); }
      }
    }
  } catch (e: any) {
    toast(esc(e?.message || "공유하지 못했어요. ‘카드 꾸미기’에서 이미지를 저장해 주세요."));
  } finally {
    if (btn) { btn.disabled = false; if (label) btn.innerHTML = label; }
  }
}

async function openCard() {
  if (!room || room.status !== "archived") return;
  const snapshot = {
    roomName: room.name, finishedAt: room.finishedAt ?? room.createdAt,
    duration: room.finishedAt ? durationText(room.finishedAt - room.createdAt) : "",
    members: room.members.length, light: fmt(TARGET), skin: profile.equipped,
  };
  const wishes = room.wishes.filter(w => w.mine);
  await document.fonts.ready;
  modal(
    `<h2>나만의 일출 카드</h2><p class="note">소망을 고르고 카드를 꾸며 보세요. 미리보기 그대로 저장·공유돼요.</p>
     <div class="card-editor-grid"><div class="card-controls">
     <label class="card-label" for="wsel">1. 카드에 담을 내 소망</label>
     <div class="field"><select id="wsel" aria-label="카드에 넣을 내 소망"><option value="">소망 없이 완료 기록만</option>${wishes.map((w, i) => `<option value="${i}">${w.vis === "private" ? "[나만 보기] " : ""}${esc(w.text.slice(0, 40))}</option>`).join("")}</select></div>
     <p id="cardPrivacy" class="note" role="status"></p>
     ${wishes.length ? `<div id="selectedWish" class="selected-wish" hidden></div>` : `<p class="note">이 방에 작성한 내 소망이 없어요. 완료 기록만 담아 꾸밀 수 있어요.</p>`}
     <label class="card-label">2. 카드 색감</label><div class="card-themes">${CARD_THEMES.map((t, i) => `<label class="card-theme"><input type="radio" name="cardTheme" value="${t.id}" ${i === 0 ? "checked" : ""}><span class="theme-swatch" style="background:linear-gradient(150deg,${t.colors[0]},${t.colors[2]},${t.colors[3]})"></span><span>${t.name}</span></label>`).join("")}</div>
     <details class="card-details"><summary>3. 제목·장식 꾸미기</summary>
       <label class="card-label" for="cardHeading">카드 제목</label><input type="text" id="cardHeading" maxlength="24" value="Sunrise 2026" aria-label="카드 제목">
       <label class="card-check"><input type="checkbox" id="cardStars" checked>내 별 스킨 장식</label>
       <label class="card-check"><input type="checkbox" id="cardBorder">얇은 테두리</label>
       <label class="card-check"><input type="checkbox" id="cardRecord" checked>참여 인원·소요 시간 표시</label>
     </details></div><div class="card-output">
     <canvas class="cardprev" id="cardc" width="1080" height="1350" aria-label="SNS에 공유할 일출 완료 카드 미리보기"></canvas>
     <div class="field"><button class="btn pri" id="dl" style="flex:1" disabled>${icon("download", 18)}이미지 저장</button><button class="btn" id="sh" disabled>${icon("share", 18)}SNS 공유</button></div>
     <p class="note" id="cardStatus" role="status">이미지를 준비하고 있어요.</p></div></div>`,
    (el) => {
      const c = $("#cardc", el) as HTMLCanvasElement;
      const save = $("#dl", el) as HTMLButtonElement, share = $("#sh", el) as HTMLButtonElement;
      let file: File | null = null, revision = 0;
      const draw = () => {
        const value = ($("#wsel", el) as HTMLSelectElement).value;
        const wish = value === "" ? undefined : wishes[+value];
        $("#cardPrivacy", el).textContent = wish?.vis === "private"
          ? "선택한 ‘나만 보기’ 소망도 저장·공유할 이미지에 포함돼요."
          : wish ? "선택한 내 소망이 이미지에 포함돼요." : "소망과 멤버 닉네임은 기본 카드에 포함되지 않아요.";
        const selected = $("#selectedWish", el);
        if (selected) { selected.hidden = !wish; selected.textContent = wish?.text ?? ""; }
        drawCompletionCard(c, { ...snapshot, wish: wish?.text,
          theme: el.querySelector<HTMLInputElement>('input[name="cardTheme"]:checked')?.value,
          heading: ($("#cardHeading", el) as HTMLInputElement).value,
          decoration: ($("#cardStars", el) as HTMLInputElement).checked,
          border: ($("#cardBorder", el) as HTMLInputElement).checked,
          showRecord: ($("#cardRecord", el) as HTMLInputElement).checked,
        });
        file = null; save.disabled = share.disabled = true;
        const current = ++revision;
        c.toBlob(blob => {
          if (current !== revision || !el.isConnected) return;
          if (!blob) { $("#cardStatus", el).textContent = "이미지를 만들지 못했어요. 다시 선택해 주세요."; return; }
          file = new File([blob], "Sunrise-2026-card.png", { type: "image/png" });
          save.disabled = share.disabled = false;
          $("#cardStatus", el).textContent = "미리보기를 확인한 뒤 공유해 주세요. SNS 공유를 지원하지 않으면 이미지를 저장해 올릴 수 있어요.";
        }, "image/png");
      };
      $("#wsel", el).addEventListener("change", draw);
      el.querySelectorAll<HTMLInputElement>('input[name="cardTheme"],#cardStars,#cardBorder,#cardRecord').forEach(input => input.addEventListener("change", draw));
      $("#cardHeading", el).addEventListener("input", draw);
      draw();
      $("#dl", el).addEventListener("click", () => {
        if (!file) return;
        const url = URL.createObjectURL(file), a = document.createElement("a");
        a.download = file.name; a.href = url; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      share.addEventListener("click", async () => {
        if (!file) return;
        try {
          if (!navigator.canShare?.({ files: [file] })) {
            $("#cardStatus", el).textContent = "이 브라우저에서는 ‘이미지 저장’ 후 원하는 SNS에 올려 주세요.";
            return;
          }
          await navigator.share({ files: [file], title: "Sunrise 2026 · 일출 완료", text: `${room?.name ?? ""}에서 함께 해를 띄웠어요 · Sunrise 2026 ${location.origin}` });
        } catch (e) {
          if ((e as DOMException).name !== "AbortError") $("#cardStatus", el).textContent = "공유하지 못했어요. 이미지를 저장해 SNS에 올려 주세요.";
        }
      });
    },
  );
}

// ---------- 모달: 소망 / 초대 / 방 ----------
function openWish() {
  if (!room || !room.isMember || room.status !== "active") return;
  modal(
    `<h2>새해 소망</h2><p class="note" style="padding-left:0">하루 ${WISH_DAILY_LIMIT}개까지 쓸 수 있어요. 쓰면 볕 +10을 받아요. 전화번호 같은 개인정보는 가려져요.</p>
     <textarea id="wtext" maxlength="${WISH_MAX_LEN}" placeholder="올해는…" aria-label="소망 내용"></textarea>
     <div class="note" style="text-align:right;padding:6px 2px 10px"><span id="wcnt" class="num">0</span>/${WISH_MAX_LEN}</div>
     <div class="seg"><label><input type="radio" name="vis" value="room" checked>${icon("users", 18)}방 멤버에게 공개</label><label><input type="radio" name="vis" value="private">${icon("lock", 18)}나만 보기</label></div>
     <div class="field" style="margin-top:16px"><button class="btn pri block" id="wgo">${icon("spark", 18)}하늘에 걸기</button></div>${supportCompact()}`,
    (el, close) => {
      const t = $("#wtext", el) as HTMLTextAreaElement;
      t.focus();
      t.addEventListener("input", () => ($("#wcnt", el).textContent = String(t.value.length)));
      $("#wgo", el).addEventListener("click", () => {
        const vis = (el.querySelector('input[name="vis"]:checked') as HTMLInputElement).value;
        if (!t.value.trim()) return toast("소망을 적어 주세요.");
        wsend({ t: "wish", text: t.value, vis });
        close();
      });
    },
  );
}

async function openInvite() {
  if (!room || !room.isMember || room.status !== "active") return;
  const current = room;
  try {
    const r = current.kind === "solo"
      ? await api<{ code: string }>(`/api/rooms/${current.id}/invite`, {}) : { code: current.code };
    if (room?.id !== current.id || room.status !== "active") return;
    const link = `${location.origin}/?join=${r.code}`;
    modal(
      `<h2>친구 초대</h2><p class="note" style="padding-left:0">링크나 코드를 받은 사람이 방에 들어올 수 있어요. 함께 접속하면 파티 보너스가 붙어요. (최대 ${MAX_MEMBERS}명)</p>
       <h3>초대 코드</h3><div class="codebox">${esc(r.code)}</div>
       <h3>초대 링크</h3><input class="copybox" id="inviteLink" type="text" readonly aria-label="친구 초대 링크" value="${esc(link)}">
       <div class="field" style="margin-top:14px"><button class="btn pri" id="inviteShare" style="flex:1">${icon("share", 18)}초대 공유</button><button class="btn" id="cp">${icon("copy", 18)}링크 복사</button></div>
       <p class="note" id="inviteStatus" role="status">링크를 공유하면 친구가 이 방에 참가할 수 있어요.</p>${supportCompact()}`,
      (el) => {
        const copy = async () => {
          try { await navigator.clipboard.writeText(link); $("#inviteStatus", el).textContent = "초대 링크를 복사했어요."; }
          catch { ($("#inviteLink", el) as HTMLInputElement).select(); $("#inviteStatus", el).textContent = "위 링크를 선택했어요. 직접 복사해 주세요."; }
        };
        $("#cp", el).addEventListener("click", copy);
        $("#inviteShare", el).addEventListener("click", async () => {
          if (!navigator.share) { await copy(); return; }
          try { await navigator.share({ title: "Sunrise 2026 · 친구 초대", text: `${current.name}에서 함께 해를 띄워요.`, url: link }); }
          catch (e) { if ((e as DOMException).name !== "AbortError") $("#inviteStatus", el).textContent = "공유하지 못했어요. 링크 복사를 이용해 주세요."; }
        });
      },
    );
  } catch (e: any) { toast(esc(e.message)); }
}

async function openRooms() {
  const [mine, pub] = await Promise.all([api("/api/me"), api("/api/rooms/public").catch(() => ({ rooms: [] }))]);
  const kindL = (k: string, st: string) => (st === "archived" ? "일출 완료" : KIND_LABEL[k as keyof typeof KIND_LABEL]);
  const kindI = (k: string, st: string) => icon(st === "archived" ? "sun" : k === "solo" ? "user" : k === "private" ? "lock" : "users", 15);
  modal(
    `<h2>내 방</h2>
     <div style="margin-top:12px">${mine.rooms.map((r: any) => `<div class="rowitem"><div class="l"><b>${kindI(r.kind, r.status)}${esc(r.name)}</b><span>${kindL(r.kind, r.status)} · ${r.members}명 · ${fmt(r.total)}</span></div><button class="btn sm" data-enter="${r.id}">${r.status === "archived" ? "구경" : "입장"}</button></div>`).join("")}</div>
     <h3>방 만들기</h3>
     <div class="field"><input type="text" id="rname" maxlength="30" placeholder="방 이름 (예: 우리 가족)" aria-label="방 이름"></div>
     <div class="field"><select id="rkind" aria-label="공개 범위"><option value="private">비공개 (코드로만 입장)</option><option value="public">공개 (목록에 노출)</option></select><button class="btn pri" id="rmk" style="flex:none">만들기</button></div>
     <h3>초대 코드로 입장</h3>
     <div class="field"><input type="text" id="rcode" maxlength="6" placeholder="6자리 코드" aria-label="초대 코드" style="text-transform:uppercase;letter-spacing:.15em"><button class="btn" id="rjoin" style="flex:none">입장</button></div>
     <div class="err" id="rerr" role="alert"></div>
     ${adSlot()}
     <h3>공개 방</h3>
     ${pub.rooms.length ? pub.rooms.map((r: any) => `<div class="rowitem"><div class="l"><b>${icon("users", 15)}${esc(r.name)}</b><span>${r.members}/${MAX_MEMBERS}명 · ${r.online}명 접속 · ${(r.progress * 100).toFixed(1)}%</span></div><button class="btn sm" data-joincode="${r.code}">참가</button></div>`).join("") : `<div class="empty">${icon("users", 30)}<div>열려 있는 공개 방이 아직 없어요.</div></div>`}
    `,
    (el, close) => {
      el.addEventListener("click", async (ev) => {
        const t = (ev.target as HTMLElement).closest("button") as HTMLButtonElement | null;
        if (!t) return;
        try {
          if (t.dataset.enter) { goRoom(t.dataset.enter); close(); }
          else if (t.dataset.joincode) { const r = await api("/api/rooms/join", { code: t.dataset.joincode }); goRoom(r.id); close(); }
          else if (t.id === "rmk") {
            const r = await api("/api/rooms", { name: ($("#rname", el) as HTMLInputElement).value, kind: ($("#rkind", el) as HTMLSelectElement).value });
            goRoom(r.id); close();
          } else if (t.id === "rjoin") {
            const r = await api("/api/rooms/join", { code: ($("#rcode", el) as HTMLInputElement).value });
            goRoom(r.id); close();
          }
        } catch (e: any) {
          if (e.data?.archived && e.data.id) { goRoom(e.data.id); close(); return; }
          $("#rerr", el).textContent = e.message;
        }
      });
    },
  );
}

function goRoom(id: string) {
  currentRoomId = id;
  room = null;
  wsend({ t: "enter", roomId: id });
}

async function enterDefault() {
  const s = await api("/api/session", { token });
  token = s.token;
  localStorage.setItem("sunrise.token", token);
  me = s.user;
  const rooms = s.rooms as { id: string; status: string }[];
  const target = currentRoomId && rooms.some((r) => r.id === currentRoomId) ? currentRoomId : (rooms.find((r) => r.status === "active") ?? rooms[0])?.id;
  if (target) goRoom(target);
}

function selectTab(name: string) {
  tab = name;
  document.querySelectorAll<HTMLElement>(".tabs button").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.tab === name)));
  document.querySelectorAll<HTMLElement>(".tabbody").forEach((x) => x.classList.toggle("on", x.id === "tab-" + name));
}

function renderSkins() {
  $("#tab-skin").innerHTML = `<p class="note">내 볕 <b class="num">${profile.sun}</b> · 소망을 쓰면 볕 +10<br>내 화면의 별과 내 소망 장식에 적용돼요.</p>` + STAR_SKINS.map(s => {
    const owned = profile.owned.includes(s.id), equipped = profile.equipped === s.id;
    return `<div class="skinrow ${equipped ? "selected" : ""}"><span class="star-preview" style="color:${s.color}" aria-hidden="true">${s.glyph}</span><div><b>${s.name}</b><small>${equipped ? "장착 중" : owned ? "보유 중" : `볕 ${s.cost}`}</small></div><button class="btn sm" data-skin="${s.id}" data-action="${owned ? "equip" : "buy"}" ${equipped || (!owned && profile.sun < s.cost) ? "disabled" : ""}>${equipped ? "장착 중" : owned ? "장착" : "구매"}</button></div>`;
  }).join("") + `<div class="sect">밤바다 소리</div><div class="sound-controls"><button class="btn" id="soundToggle" aria-pressed="${sound.active}">${sound.active ? "소리 끄기" : "소리 켜기"}</button><label>음량 <input id="soundVolume" type="range" min="0" max="100" value="${Math.round(sound.volume * 100)}" aria-label="소리 음량"></label><p class="note" id="soundStatus" role="status"></p></div>`;
  $("#soundToggle").addEventListener("click", async () => {
    await sound.toggle();
    renderSkins();
    if (sound.failed) $("#soundStatus").textContent = "소리를 불러오지 못했어요. 다시 켜 보세요.";
  });
  $("#soundVolume").addEventListener("input", e => sound.setVolume(+(e.target as HTMLInputElement).value / 100));
}

// ---------- 입력 ----------
let lastFloat = 0;
function doClick(x: number, y: number) {
  if (!room || !room.isMember || room.status !== "active") return;
  pendingClicks++;
  sound.play("click");
  localGain += room.clickValue;
  scene.burst(x, y, 4);
  const now = performance.now();
  if (now - lastFloat > 70) {
    lastFloat = now;
    const f = document.createElement("div");
    f.className = "float num";
    f.textContent = "+" + fmt(room.clickValue);
    f.style.left = x - 12 + (Math.random() - 0.5) * 30 + "px";
    f.style.top = y - 20 + "px";
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }
  hintGone = true;
  $("#hint").hidden = true;
}
let dragX: number | null = null;
canvas.addEventListener("pointerdown", (e) => {
  if (room?.status === "archived") {
    dragX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  } else doClick(e.clientX, e.clientY);
});
canvas.addEventListener("pointermove", (e) => {
  if (dragX === null) return;
  scene.drag(e.clientX - dragX);
  dragX = e.clientX;
});
canvas.addEventListener("pointerup", () => (dragX = null));
canvas.addEventListener("pointercancel", () => (dragX = null));
addEventListener("keydown", (e) => {
  if ((e.key === " " || e.key === "Enter") && document.activeElement === document.body && !document.querySelector(".modalbg")) {
    e.preventDefault();
    const p = scene.sunPos();
    doClick(p.x, p.y);
  }
});
setInterval(() => {
  if (pendingClicks > 0) {
    wsend({ t: "click", n: pendingClicks });
    pendingClicks = 0;
  }
}, 400);

app.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const b = t.closest("button") as HTMLButtonElement | null;
  if (!b) return;
  if (b.dataset.tab) selectTab(b.dataset.tab);
  else if (b.dataset.burst !== undefined) wsend({ t: "burst", id: BURSTS[+b.dataset.burst].id });
  else if (b.dataset.skin) wsend({ t: "skin", id: b.dataset.skin, action: b.dataset.action });
  else if (b.dataset.gen) wsend({ t: "buy", kind: "gen", idx: +b.dataset.gen });
  else if (b.dataset.click) wsend({ t: "buy", kind: "click", idx: +b.dataset.click });
  else if (b.id === "roomBtn") void openRooms();
  else if (b.id === "inviteBtn") void openInvite();
  else if (b.id === "shareCardBtn") void openCard();
  else if (b.id === "wishBtn" || b.dataset.act === "wish") openWish();
  else if (b.dataset.act === "quick") void quickShareCard(b as HTMLButtonElement);
  else if (b.dataset.act === "x") void quickShareCard(b as HTMLButtonElement, "x");
  else if (b.dataset.act === "card") void openCard();
  else if (b.dataset.act === "rooms") void openRooms();
  else if (b.dataset.act === "dismiss") { endingDismissed = true; renderEnding(); }
});

// ---------- 시작 ----------
setInterval(renderLive, 100);
setInterval(() => { if (room && room.status === "active") { updateShop(); } }, 500);

const auth = initAuth({ api, modal, toast, icon, esc, refreshRoom: () => currentRoomId && goRoom(currentRoomId) });

(async () => {
  try {
    // 소셜 로그인에서 돌아온 경우: 교환한 토큰으로 계정을 바꾼다.
    const ar = await handleAuthReturn(api);
    // 처음 온 방문자(토큰 없음, 초대/로그인 복귀 아님)에게만 랜딩을 보여 준다.
    if (!token && !ar.token && !localStorage.getItem("sunrise.landing") && !new URLSearchParams(location.search).get("join")) await showLanding();
    if (ar.token) {
      token = ar.token;
      localStorage.setItem("sunrise.token", token);
      currentRoomId = "";
      localStorage.removeItem("sunrise.room");
    }
    await enterDefault();
    void auth.refresh();
    if (!me.tutorialDone) setTimeout(() => runTutorial(() => { me.tutorialDone = true; void api("/api/tutorial/done", {}).catch(() => {}); }), 800);
    if (ar.notice) toast(esc(ar.notice), "", "check");
    if (ar.error) toast(esc(ar.error));
    connect();
    const code = new URLSearchParams(location.search).get("join");
    if (code) {
      history.replaceState(null, "", "/");
      try {
        const r = await api("/api/rooms/join", { code });
        goRoom(r.id);
        toast("방에 들어왔어요!");
      } catch (e: any) {
        if (e.data?.archived && e.data.id) goRoom(e.data.id);
        else toast(esc(e.message));
      }
    }
  } catch {
    toast("서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
})();
