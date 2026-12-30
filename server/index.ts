import Fastify from "fastify";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { existsSync, readFileSync } from "node:fs";
import { db } from "./db.js";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Conn,
  handleBurst, handleSkin, registerClient, unregisterClient,
  createRoom,
  createUser,
  enterRoom,
  flushAll,
  getUserSun,
  handleBuy,
  handleClick,
  handleWish,
  joinRoom,
  leaveRoom,
  listPublicRooms,
  loadRoom,
  myRooms,
  myWishes,
  openInvite,
  renameUser,
  roomByCode,
  send,
  setRoomSettings,
  startLoops,
  userByToken,
} from "./game.js";
import { registerAuth } from "./auth.js";
import { registerOps, startBackups, trustProxy } from "./ops.js";

const app = Fastify({ logger: { level: "warn" }, trustProxy });
await app.register(websocket);
registerOps(app);
registerAuth(app);

const authed = (req: { headers: Record<string, unknown> }) => {
  const t = req.headers["x-token"];
  return typeof t === "string" ? userByToken(t) : null;
};

// ---------- REST ----------
const tutorialDone = (id: string) => !!(db.prepare("SELECT tutorial_done AS t FROM users WHERE id = ?").get(id) as any)?.t;

app.post("/api/tutorial/done", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  db.prepare("UPDATE users SET tutorial_done = 1 WHERE id = ?").run(u.id);
  return { ok: true };
});

app.post("/api/session", async (req) => {
  const body = (req.body ?? {}) as { token?: string };
  let user = body.token ? userByToken(body.token) : null;
  if (!user) user = createUser();
  return { token: user.token, user: { id: user.id, nickname: user.nickname, sun: getUserSun(user.id), tutorialDone: tutorialDone(user.id) }, rooms: myRooms(user.id) };
});

app.get("/api/me", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  return { user: { id: u.id, nickname: u.nickname, sun: getUserSun(u.id), tutorialDone: tutorialDone(u.id) }, rooms: myRooms(u.id) };
});

app.post("/api/nickname", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  renameUser(u.id, String((req.body as any)?.nickname ?? ""));
  return { ok: true };
});

app.get("/api/rooms/public", async () => ({ rooms: listPublicRooms() }));

app.post("/api/rooms", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  const b = (req.body ?? {}) as { name?: string; kind?: string };
  const kind = b.kind === "public" ? "public" : "private";
  const name = String(b.name ?? "").trim() || `${u.nickname}의 방`;
  const room = createRoom(u.id, name, kind);
  return { id: room.id, code: room.code };
});

app.post("/api/rooms/join", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  const code = String((req.body as any)?.code ?? "").trim().toUpperCase();
  const room = roomByCode(code);
  if (!room) return reply.code(404).send({ error: "그런 코드의 방이 없어요." });
  const err = joinRoom(room, u.id);
  if (err) return reply.code(400).send({ error: err, id: room.id, archived: room.status === "archived" });
  return { id: room.id };
});

app.post("/api/rooms/:id/invite", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  const room = loadRoom((req.params as any).id);
  if (!room) return reply.code(404).send({ error: "방을 찾을 수 없어요." });
  const err = openInvite(room, u.id);
  if (err) return reply.code(403).send({ error: err });
  return { code: room.code, kind: room.kind };
});

app.post("/api/rooms/:id/settings", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  const room = loadRoom((req.params as any).id);
  if (!room) return reply.code(404).send({ error: "방을 찾을 수 없어요." });
  const b = (req.body ?? {}) as any;
  const err = setRoomSettings(room, u.id, {
    kind: b.kind === "public" || b.kind === "private" ? b.kind : undefined,
    buyMode: b.buyMode === "anyone" || b.buyMode === "owner" ? b.buyMode : undefined,
    name: typeof b.name === "string" && b.name.trim() ? b.name.trim() : undefined,
  });
  if (err) return reply.code(403).send({ error: err });
  return { ok: true };
});

app.get("/api/wishes", async (req, reply) => {
  const u = authed(req);
  if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
  return { wishes: myWishes(u.id) };
});

// ---------- WebSocket ----------
app.register(async (f) => {
  f.get("/ws", { websocket: true }, (socket) => {
    const ws = socket as unknown as Conn["ws"];
    let conn: Conn | null = null;
    ws.on("message", (raw: Buffer) => {
      let m: any;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (m.t === "hello") {
        if (conn) return;
        const u = typeof m.token === "string" ? userByToken(m.token) : null;
        if (!u) {
          ws.send(JSON.stringify({ t: "err", msg: "세션이 만료됐어요. 새로고침해 주세요." }));
          return;
        }
        conn = { ws, userId: u.id, nickname: u.nickname, roomId: null, lastClickAt: Date.now(), clickBudget: 6 };
        registerClient(conn);
        send(conn, { t: "welcome", user: { id: u.id, nickname: u.nickname, sun: getUserSun(u.id) } });
        return;
      }
      if (!conn) return;
      switch (m.t) {
        case "burst": {
          const err = handleBurst(conn, String(m.id));
          if (err) send(conn, { t: "err", msg: err });
          break;
        }
        case "skin": {
          const err = handleSkin(conn, String(m.action), String(m.id));
          if (err) send(conn, { t: "err", msg: err });
          break;
        }
        case "enter": {
          const err = enterRoom(conn, String(m.roomId));
          if (err) send(conn, { t: "err", msg: err });
          break;
        }
        case "click":
          handleClick(conn, Number(m.n) || 0);
          break;
        case "buy": {
          const err = handleBuy(conn, String(m.kind), Number(m.idx));
          if (err) send(conn, { t: "toast", msg: err });
          break;
        }
        case "wish": {
          const err = handleWish(conn, String(m.text ?? ""), String(m.vis ?? "room"));
          if (err) send(conn, { t: "toast", msg: err });
          break;
        }
      }
    });
    ws.on("close", () => {
      if (conn) { leaveRoom(conn); unregisterClient(conn); }
    });
  });
});

// ---------- 정적 파일 (빌드 결과) ----------
const dist = resolve(fileURLToPath(new URL("..", import.meta.url)), "web/dist");
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist, index: false });
  // index.html 은 SNS 미리보기(og:*)의 주소를 맞추기 위해 매 요청 치환해서 내려 준다.
  const rawIndex = readFileSync(resolve(dist, "index.html"), "utf8");
  const sendIndex = (req: { protocol: string; host: string }, reply: any) => {
    const pub = (process.env.PUBLIC_URL ?? "").trim().replace(/\/$/, "");
    const origin = /^https?:\/\/[^\s"<>]+$/.test(pub) ? pub : `${req.protocol}://${req.host}`.replace(/[^A-Za-z0-9:/.\-\[\]]/g, "");
    return reply.type("text/html; charset=utf-8").header("cache-control", "no-cache").send(rawIndex.replaceAll("__ORIGIN__", origin));
  };
  app.get("/", async (req, reply) => sendIndex(req, reply));
  app.get("/index.html", async (req, reply) => sendIndex(req, reply));
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api")) return reply.code(404).send({ error: "not found" });
    return sendIndex(req, reply);
  });
}

startLoops();
startBackups();
const port = Number(process.env.PORT ?? 3417);
await app.listen({ port, host: "0.0.0.0" });
console.log(`일출 서버: http://localhost:${port}`);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    flushAll();
    process.exit(0);
  });
}
