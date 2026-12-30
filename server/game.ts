import { randomBytes, randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { db } from "./db.js";
import {
  BURSTS, STAR_SKINS, burstCost,
  CLICK_UPGRADES,
  GENERATORS,
  MAX_CPS,
  MAX_MEMBERS,
  OFFLINE_CAP_MS,
  TARGET,
  WISH_DAILY_LIMIT,
  WISH_MAX_LEN,
  autoRate,
  clickValue,
  genCost,
  partyMult,
} from "../shared/config.js";

export type RoomKind = "solo" | "private" | "public";

export interface RoomState {
  burstUntil: number;
  cooldowns: Record<string, number>;
  vault: number;
  total: number;
  counts: number[];
  clickLevel: number;
  lastSettle: number; // ms
  lastOnlineAt: number; // ms, 마지막으로 접속자가 있었던 시각
}

export interface RoomRT {
  id: string;
  code: string;
  name: string;
  kind: RoomKind;
  ownerId: string;
  buyMode: "anyone" | "owner";
  status: "active" | "archived";
  state: RoomState;
  createdAt: number;
  finishedAt: number | null;
  conns: Set<Conn>;
  dirty: boolean;
  contrib: Map<string, number>;
}

export interface Conn {
  ws: WebSocket;
  userId: string;
  nickname: string;
  roomId: string | null;
  lastClickAt: number;
  clickBudget: number;
}

const rooms = new Map<string, RoomRT>();

// ---------- 사용자 ----------
const ADJ = ["새벽", "푸른", "따뜻한", "고요한", "반짝이는", "먼바다의", "첫"];
const NOUN = ["갈매기", "등대지기", "파도", "순례자", "어부", "별지기", "바람"];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export interface User {
  id: string;
  token: string;
  nickname: string;
  sun: number;
}

export function createUser(): User {
  const u: User = {
    id: randomUUID(),
    token: randomBytes(24).toString("hex"),
    nickname: `${pick(ADJ)} ${pick(NOUN)} ${Math.floor(Math.random() * 900 + 100)}`,
    sun: 0,
  };
  db.prepare("INSERT INTO users (id, token, nickname, sun, created_at) VALUES (?,?,?,?,?)").run(
    u.id, u.token, u.nickname, 0, Date.now(),
  );
  createRoom(u.id, `${u.nickname}의 일출`, "solo");
  return u;
}

export function userByToken(token: string): User | null {
  const r = db.prepare("SELECT id, token, nickname, sun FROM users WHERE token = ?").get(token) as
    | User
    | undefined;
  return r ?? null;
}

export function renameUser(userId: string, nickname: string) {
  const n = nickname.trim().slice(0, 16);
  if (!n) return;
  db.prepare("UPDATE users SET nickname = ? WHERE id = ?").run(n, userId);
}

// ---------- 방 ----------
function newCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    let c = "";
    for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
    const exists = db.prepare("SELECT 1 FROM rooms WHERE code = ?").get(c);
    if (!exists) return c;
  }
}

export function createRoom(ownerId: string, name: string, kind: RoomKind): RoomRT {
  const now = Date.now();
  const id = randomUUID();
  const state: RoomState = {
    burstUntil: 0, cooldowns: {},
    vault: 0,
    total: 0,
    counts: GENERATORS.map(() => 0),
    clickLevel: 0,
    lastSettle: now,
    lastOnlineAt: now,
  };
  const code = newCode();
  db.prepare(
    "INSERT INTO rooms (id, code, name, kind, owner_id, buy_mode, status, state, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
  ).run(id, code, name.slice(0, 30), kind, ownerId, "anyone", "active", JSON.stringify(state), now);
  db.prepare("INSERT INTO members (room_id, user_id, joined_at) VALUES (?,?,?)").run(id, ownerId, now);
  return loadRoom(id)!;
}

export function loadRoom(id: string): RoomRT | null {
  const cached = rooms.get(id);
  if (cached) return cached;
  const r = db.prepare("SELECT * FROM rooms WHERE id = ?").get(id) as any;
  if (!r) return null;
  const rt: RoomRT = {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    ownerId: r.owner_id,
    buyMode: r.buy_mode,
    status: r.status,
    state: normalizeState(JSON.parse(r.state), r.status),
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    conns: new Set(),
    dirty: false,
    contrib: new Map(),
  };
  const ms = db.prepare("SELECT user_id, contrib FROM members WHERE room_id = ?").all(id) as any[];
  rt.state.burstUntil ??= 0;
  rt.state.cooldowns ??= {};
  for (const m of ms) rt.contrib.set(m.user_id, m.contrib);
  rooms.set(id, rt);
  // 마지막 저장 이후 경과분(오프라인 생산)을 정산한다.
  settle(rt, Date.now());
  return rt;
}

export function roomByCode(code: string): RoomRT | null {
  const r = db.prepare("SELECT id FROM rooms WHERE code = ?").get(code.toUpperCase()) as any;
  return r ? loadRoom(r.id) : null;
}

export function isMember(roomId: string, userId: string): boolean {
  return !!db.prepare("SELECT 1 FROM members WHERE room_id = ? AND user_id = ?").get(roomId, userId);
}

export function memberCount(roomId: string): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM members WHERE room_id = ?").get(roomId) as any).c;
}

export function joinRoom(room: RoomRT, userId: string): string | null {
  if (room.status === "archived") return "이미 해가 뜬 방이에요. 구경만 할 수 있어요.";
  if (room.kind === "solo") return "솔로 방은 초대 링크를 만든 뒤에 들어올 수 있어요.";
  if (isMember(room.id, userId)) return null;
  if (memberCount(room.id) >= MAX_MEMBERS) return `방이 가득 찼어요 (최대 ${MAX_MEMBERS}명).`;
  db.prepare("INSERT INTO members (room_id, user_id, joined_at) VALUES (?,?,?)").run(room.id, userId, Date.now());
  room.contrib.set(userId, 0);
  return null;
}

/** 솔로 방을 초대 가능한 비공개 방으로 전환한다. */
export function openInvite(room: RoomRT, userId: string): string | null {
  if (room.ownerId !== userId) return "방장만 초대 링크를 만들 수 있어요.";
  if (room.kind === "solo") {
    room.kind = "private";
    db.prepare("UPDATE rooms SET kind = 'private' WHERE id = ?").run(room.id);
    broadcastState(room);
  }
  return null;
}

export function setRoomSettings(room: RoomRT, userId: string, s: { kind?: RoomKind; buyMode?: "anyone" | "owner"; name?: string }): string | null {
  if (room.ownerId !== userId) return "방장만 바꿀 수 있어요.";
  if (s.kind && s.kind !== "solo" && room.kind !== "solo") {
    room.kind = s.kind;
    db.prepare("UPDATE rooms SET kind = ? WHERE id = ?").run(room.kind, room.id);
  }
  if (s.buyMode) {
    room.buyMode = s.buyMode;
    db.prepare("UPDATE rooms SET buy_mode = ? WHERE id = ?").run(room.buyMode, room.id);
  }
  if (s.name) {
    room.name = s.name.slice(0, 30);
    db.prepare("UPDATE rooms SET name = ? WHERE id = ?").run(room.name, room.id);
  }
  broadcastState(room);
  return null;
}

export function listPublicRooms() {
  const rs = db.prepare("SELECT id FROM rooms WHERE kind = 'public' AND status = 'active' ORDER BY created_at DESC LIMIT 50").all() as any[];
  return rs.map((r) => {
    const room = loadRoom(r.id)!;
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      members: memberCount(room.id),
      online: room.conns.size,
      progress: Math.min(1, room.state.total / TARGET),
    };
  });
}

export function myRooms(userId: string) {
  const rs = db.prepare(
    "SELECT r.id FROM rooms r JOIN members m ON m.room_id = r.id WHERE m.user_id = ? ORDER BY r.status ASC, r.created_at DESC",
  ).all(userId) as any[];
  return rs.map((r) => {
    const room = loadRoom(r.id)!;
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      kind: room.kind,
      status: room.status,
      members: memberCount(room.id),
      total: room.state.total,
    };
  });
}

// ---------- 경제 ----------
function econ(room: RoomRT) {
  return { counts: room.state.counts, clickLevel: room.state.clickLevel, solo: room.kind === "solo" };
}

function effOnline(room: RoomRT): number {
  return new Set([...room.conns].map(c => c.userId)).size;
}

/** 시각 now 까지의 자동 생산을 정산한다. */
export function settle(room: RoomRT, now: number) {
  if (room.status === "archived") {
    room.state.lastSettle = now;
    return;
  }
  const s = room.state;
  const dt = Math.max(0, now - s.lastSettle);
  if (dt === 0) return;
  const online = effOnline(room);
  let allowedMs = dt;
  if (online === 0) {
    const remain = Math.max(0, s.lastOnlineAt + OFFLINE_CAP_MS - s.lastSettle);
    allowedMs = Math.min(dt, remain);
  } else {
    s.lastOnlineAt = now;
  }
  const rate = autoRate(econ(room));
  if (rate > 0 && allowedMs > 0) {
    const pm = online > 0 ? partyMult(online) : 1;
    gain(room, (rate * allowedMs * pm) / 1000);
  }
  s.lastSettle = now;
}

/** 예전 규칙(누적)으로 저장된 방은 진행도를 보유 빛으로 맞춘다. 끝난 방은 그대로 둔다. */
function normalizeState(st: any, status: string) {
  if (status !== "archived" && typeof st.vault === "number" && st.total !== st.vault) st.total = st.vault;
  return st;
}

/** 빛을 쓰면 목표 진행도(total)도 같이 줄어든다. total 은 항상 보유 빛(vault)과 같다. */
function spend(s: RoomRT["state"], cost: number) {
  s.vault -= cost;
  s.total = Math.max(0, s.total - cost);
}

function gain(room: RoomRT, amount: number) {
  const s = room.state;
  s.vault += amount;
  s.total += amount;
  room.dirty = true;
  if (s.total >= TARGET) finish(room);
}

function finish(room: RoomRT) {
  if (room.status === "archived") return;
  room.status = "archived";
  room.finishedAt = Date.now();
  room.state.total = Math.max(room.state.total, TARGET);
  db.prepare("UPDATE rooms SET status = 'archived', finished_at = ? WHERE id = ?").run(room.finishedAt, room.id);
  persist(room);
  for (const c of room.conns) {
    send(c, { t: "sunrise" });
    sendRoom(c, room);
  }
}

export function persist(room: RoomRT) {
  db.prepare("UPDATE rooms SET state = ? WHERE id = ?").run(JSON.stringify(room.state), room.id);
  const up = db.prepare("UPDATE members SET contrib = ? WHERE room_id = ? AND user_id = ?");
  for (const [uid, v] of room.contrib) up.run(v, room.id, uid);
  room.dirty = false;
}

// ---------- 통신 ----------
export function send(c: Conn, msg: unknown) {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}

function wishesFor(room: RoomRT, userId: string) {
  const rows = db.prepare(
    `SELECT w.id, w.user_id, w.text, w.vis, w.created_at, u.nickname
     FROM wishes w JOIN users u ON u.id = w.user_id
     WHERE w.room_id = ? AND w.hidden = 0 AND (w.vis = 'room' OR w.user_id = ?)
     ORDER BY w.id DESC LIMIT 200`,
  ).all(room.id, userId) as any[];
  return rows.map((w) => ({
    id: w.id,
    mine: w.user_id === userId,
    nickname: w.nickname,
    text: w.text,
    vis: w.vis,
    at: w.created_at,
  }));
}

function membersList(room: RoomRT) {
  const rows = db.prepare(
    "SELECT m.user_id, u.nickname FROM members m JOIN users u ON u.id = m.user_id WHERE m.room_id = ?",
  ).all(room.id) as any[];
  const online = new Set([...room.conns].map((c) => c.userId));
  return rows
    .map((r) => ({ id: r.user_id, nickname: r.nickname, online: online.has(r.user_id), contrib: room.contrib.get(r.user_id) ?? 0, owner: r.user_id === room.ownerId }))
    .sort((a, b) => b.contrib - a.contrib);
}

function stateMsg(room: RoomRT) {
  const e = econ(room);
  const online = effOnline(room);
  return {
    t: "state",
    vault: room.state.vault,
    total: room.state.total,
    counts: room.state.counts,
    clickLevel: room.state.clickLevel,
    burstUntil: room.state.burstUntil,
    cooldowns: room.state.cooldowns,
    online,
    kind: room.kind,
    buyMode: room.buyMode,
    status: room.status,
    rate: autoRate(e) * (online > 0 ? partyMult(online) : 1),
    clickValue: clickValue(e, online) * partyMult(online) * (room.state.burstUntil > Date.now() ? 5 : 1),
    party: partyMult(online),
    now: Date.now(),
  };
}

export function sendRoom(c: Conn, room: RoomRT) {
  send(c, { t: "profile", ...cosmeticsFor(c.userId) });
  const member = isMember(room.id, c.userId);
  send(c, {
    ...stateMsg(room),
    t: "room",
    id: room.id,
    code: room.code,
    name: room.name,
    isOwner: room.ownerId === c.userId,
    isMember: member,
    createdAt: room.createdAt,
    finishedAt: room.finishedAt,
    members: membersList(room),
    wishes: wishesFor(room, c.userId),
  });
}

export function broadcastState(room: RoomRT) {
  const m = stateMsg(room);
  for (const c of room.conns) send(c, m);
}

export function enterRoom(c: Conn, roomId: string): string | null {
  const room = loadRoom(roomId);
  if (!room) return "방을 찾을 수 없어요.";
  const member = isMember(room.id, c.userId);
  if (!member && room.kind === "private" && room.status === "active") return "초대 코드가 필요한 방이에요.";
  if (!member && room.kind === "solo") return "비공개 솔로 방이에요.";
  leaveRoom(c);
  settle(room, Date.now());
  c.roomId = room.id;
  if (member && room.status === "active") {
    room.conns.add(c);
    room.state.lastOnlineAt = Date.now();
  }
  sendRoom(c, room);
  if (member) broadcastState(room);
  return null;
}

export function leaveRoom(c: Conn) {
  if (!c.roomId) return;
  const room = rooms.get(c.roomId);
  c.roomId = null;
  if (!room) return;
  if (room.conns.has(c)) {
    settle(room, Date.now());
    room.conns.delete(c);
    room.state.lastOnlineAt = Date.now();
    persist(room);
    broadcastState(room);
  }
}

// ---------- 행동 ----------
export function handleClick(c: Conn, n: number) {
  const room = c.roomId ? rooms.get(c.roomId) : null;
  if (!room || !room.conns.has(c) || room.status !== "active") return;
  const now = Date.now();
  // 토큰 버킷: 초당 MAX_CPS, 짧은 연타용 버스트 허용
  c.clickBudget = Math.min(MAX_CPS * 2, c.clickBudget + ((now - c.lastClickAt) / 1000) * MAX_CPS);
  c.lastClickAt = now;
  const ok = Math.max(0, Math.min(Math.floor(n), Math.floor(c.clickBudget)));
  if (ok <= 0) return;
  c.clickBudget -= ok;
  settle(room, now);
  if (room.status !== "active") return;
  const amount = ok * clickValue(econ(room), effOnline(room)) * partyMult(effOnline(room)) * (room.state.burstUntil > now ? 5 : 1);
  room.contrib.set(c.userId, (room.contrib.get(c.userId) ?? 0) + amount);
  gain(room, amount);
}

export function handleBuy(c: Conn, kind: string, idx: number): string | null {
  const room = c.roomId ? rooms.get(c.roomId) : null;
  if (!room || !room.conns.has(c) || room.status !== "active") return "구매할 수 없어요.";
  if (room.buyMode === "owner" && room.ownerId !== c.userId) return "방장만 구매할 수 있어요.";
  settle(room, Date.now());
  if (room.status !== "active") return "이미 해가 뜬 방이에요.";
  const s = room.state;
  if (kind === "gen") {
    if (!Number.isInteger(idx) || idx < 0 || idx >= GENERATORS.length) return "잘못된 요청이에요.";
    const cost = genCost(econ(room), idx);
    if (s.vault < cost) return "빛이 모자라요.";
    spend(s, cost);
    s.counts[idx] += 1;
  } else if (kind === "click") {
    if (s.clickLevel >= CLICK_UPGRADES.length) return "모두 구매했어요.";
    const cost = CLICK_UPGRADES[s.clickLevel].cost;
    if (s.vault < cost) return "빛이 모자라요.";
    spend(s, cost);
    s.clickLevel += 1;
  } else return "잘못된 요청이에요.";
  room.dirty = true;
  broadcastState(room);
  send(c, { t: "purchased" });
  return null;
}

const PHONE = /(\+?\d[\d\s-]{8,}\d)/g;

export function handleBurst(c: Conn, id: string): string | null {
  const room = c.roomId ? rooms.get(c.roomId) : null;
  const tool = BURSTS.find(b => b.id === id);
  if (!tool || !room || !room.conns.has(c) || !isMember(room.id, c.userId)) return "사용할 수 없어요.";
  if (room.buyMode === "owner" && room.ownerId !== c.userId) return "방장만 사용할 수 있어요.";
  const now = Date.now();
  settle(room, now);
  if (room.status !== "active") return "이미 해가 뜬 방이에요.";
  const s = room.state;
  if ((s.cooldowns[id] ?? 0) > now) return "아직 충전 중이에요.";
  if (id !== "ritual" && s.vault < 10_000) return "보유 빛 10K부터 사용할 수 있어요.";
  const before = s.vault;
  const cost = burstCost(id, before, s.clickLevel);
  if (before < cost) return "빛이 모자라요.";
  spend(s, cost);
  s.cooldowns[id] = now + tool.cooldown;
  if (id === "ritual") s.burstUntil = now + 60_000;
  else gain(room, before * (id === "firework" ? 0.05 : 0.02 * Math.min(5, effOnline(room))));
  room.dirty = true;
  persist(room);
  broadcastState(room);
  for (const member of room.conns) send(member, { t: "burst", id, roomId: room.id });
  return null;
}

export function cosmeticsFor(userId: string) {
  const row = db.prepare("SELECT owned, equipped FROM cosmetics WHERE user_id = ?").get(userId) as any;
  return { sun: getUserSun(userId), owned: row ? JSON.parse(row.owned) as string[] : ["basic"], equipped: row?.equipped ?? "basic" };
}

const clients = new Set<Conn>();
export function registerClient(c: Conn) { clients.add(c); }
export function unregisterClient(c: Conn) { clients.delete(c); }
function syncProfile(userId: string) {
  const profile = cosmeticsFor(userId);
  for (const c of clients) if (c.userId === userId) send(c, { t: "profile", ...profile });
}
export function handleSkin(c: Conn, action: string, id: string): string | null {
  const skin = STAR_SKINS.find(s => s.id === id);
  if (!skin || !["buy", "equip"].includes(action)) return "잘못된 꾸미기 요청이에요.";
  db.exec("BEGIN IMMEDIATE");
  try {
    const p = cosmeticsFor(c.userId);
    if (!p.owned.includes(id)) {
      if (action !== "buy") { db.exec("ROLLBACK"); return "먼저 별을 구매해 주세요."; }
      if (p.sun < skin.cost) { db.exec("ROLLBACK"); return "볕이 모자라요."; }
      db.prepare("UPDATE users SET sun = sun - ? WHERE id = ?").run(skin.cost, c.userId);
      p.owned.push(id);
    }
    db.prepare("INSERT INTO cosmetics (user_id, owned, equipped) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET owned=excluded.owned, equipped=excluded.equipped")
      .run(c.userId, JSON.stringify(p.owned), action === "equip" ? id : p.equipped);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  syncProfile(c.userId);
  send(c, { t: "skinChanged", action });
  return null;
}

export function handleWish(c: Conn, text: string, vis: string): string | null {
  const room = c.roomId ? rooms.get(c.roomId) : null;
  if (!room || !isMember(room.id, c.userId)) return "방 멤버만 소망을 쓸 수 있어요.";
  if (room.status !== "active") return "이미 해가 뜬 방이에요.";
  let t = String(text ?? "").trim().replace(/\s+/g, " ");
  if (!t) return "소망을 적어 주세요.";
  if (t.length > WISH_MAX_LEN) return `소망은 ${WISH_MAX_LEN}자까지 쓸 수 있어요.`;
  t = t.replace(PHONE, "●●●");
  const v = vis === "private" ? "private" : "room";
  const since = Date.now() - 24 * 3600 * 1000;
  const cnt = (db.prepare("SELECT COUNT(*) AS c FROM wishes WHERE user_id = ? AND created_at > ?").get(c.userId, since) as any).c;
  if (cnt >= WISH_DAILY_LIMIT) return `소망은 하루 ${WISH_DAILY_LIMIT}개까지 쓸 수 있어요.`;
  db.prepare("INSERT INTO wishes (room_id, user_id, text, vis, created_at) VALUES (?,?,?,?,?)").run(room.id, c.userId, t, v, Date.now());
  db.prepare("UPDATE users SET sun = sun + 10 WHERE id = ?").run(c.userId);
  syncProfile(c.userId);
  // 방 멤버에게 갱신(각자 볼 수 있는 소망만)
  for (const conn of room.conns) send(conn, { t: "wishes", wishes: wishesFor(room, conn.userId) });
  send(c, { t: "toast", msg: "소망이 하늘에 걸렸어요. 볕 +10" });
  return null;
}

export function getUserSun(userId: string): number {
  return ((db.prepare("SELECT sun FROM users WHERE id = ?").get(userId) as any)?.sun ?? 0);
}

/** 내 소망 보관함 (비공개 포함, 전 방). */
export function myWishes(userId: string) {
  return db.prepare(
    `SELECT w.id, w.text, w.vis, w.created_at AS at, r.name AS roomName, r.status AS roomStatus
     FROM wishes w JOIN rooms r ON r.id = w.room_id WHERE w.user_id = ? AND w.hidden = 0 ORDER BY w.id DESC LIMIT 200`,
  ).all(userId);
}

// ---------- 주기 작업 ----------
export function startLoops() {
  // 1초마다 접속자가 있는 방을 정산하고 상태를 방송한다.
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.conns.size === 0 || room.status !== "active") continue;
      settle(room, now);
      if (room.status === "active") broadcastState(room);
    }
  }, 1000);
  // 5초마다 변경된 방을 저장한다.
  setInterval(() => {
    for (const room of rooms.values()) if (room.dirty) persist(room);
    // 접속자가 없고 저장도 끝난 방은 메모리에서 내린다.
    for (const [id, room] of rooms) if (room.conns.size === 0 && !room.dirty) rooms.delete(id);
  }, 5000);
}

export function flushAll() {
  for (const room of rooms.values()) persist(room);
}

/**
 * 계정 병합/삭제처럼 DB 를 직접 고치기 전에 호출한다.
 * 해당 방을 저장하고, 접속 중인 연결은 끊고, 메모리 캐시에서 내린다.
 */
export function releaseRooms(ids: string[]) {
  for (const id of ids) {
    const r = rooms.get(id);
    if (!r) continue;
    persist(r);
    rooms.delete(id);
    for (const c of [...r.conns]) c.ws.close(4001, "account-changed");
  }
}
