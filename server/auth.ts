// 소셜 로그인(OAuth 2.0 인가 코드 방식) + 비회원 계정 승격/병합 + 계정 삭제.
//
// 흐름
//  1) 클라이언트: POST /api/auth/:provider/start (x-token 필요) → { url } 로 이동
//  2) 제공자 로그인 후 GET /api/auth/:provider/callback 로 돌아옴 (state 검증, 코드 교환)
//  3) 서버는 일회용 코드를 만들어 /?auth=<code> 로 리다이렉트 (토큰을 URL 에 싣지 않음)
//  4) 클라이언트: POST /api/auth/exchange { code } → { token }
//
// 저장하는 개인정보: 제공자별 계정 식별자(subject)뿐. 이메일/실명/프로필 사진은 요청도 저장도 하지 않는다.
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { db } from "./db.js";
import { createUser, releaseRooms, userByToken, type User } from "./game.js";

db.exec(`
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS idx_identities_user ON identities(user_id);
`);

// ---------- 설정 ----------
try {
  process.loadEnvFile(".env");
} catch {
  /* .env 없음 */
}
const env = (k: string) => (process.env[k] ?? "").trim();
const port = () => Number(process.env.PORT ?? 3417);
const publicUrl = () => (env("PUBLIC_URL") || `http://localhost:${port()}`).replace(/\/$/, "");
const redirectUri = (id: string) => `${publicUrl()}/api/auth/${id}/callback`;
const DEV_AUTH = env("DEV_AUTH") === "1";

interface Profile {
  subject: string;
}
interface Provider {
  id: string;
  label: string;
  pkce?: boolean;
  configured(): boolean;
  authorize(p: { state: string; challenge?: string }): string;
  profile(code: string, state: string, verifier?: string): Promise<Profile>;
}

async function postForm(url: string, params: Record<string, string>) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`token ${r.status}`);
  return (await r.json()) as any;
}
async function getJson(url: string, bearer: string) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`profile ${r.status}`);
  return (await r.json()) as any;
}
const q = (base: string, params: Record<string, string | undefined>) => {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
};

const PROVIDERS: Provider[] = [
  {
    id: "google",
    label: "Google",
    pkce: true,
    configured: () => !!(env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET")),
    authorize: ({ state, challenge }) =>
      q("https://accounts.google.com/o/oauth2/v2/auth", {
        client_id: env("GOOGLE_CLIENT_ID"),
        redirect_uri: redirectUri("google"),
        response_type: "code",
        scope: "openid", // 식별자(sub)만 필요하다
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      }),
    async profile(code, _state, verifier) {
      const t = await postForm("https://oauth2.googleapis.com/token", {
        grant_type: "authorization_code",
        code,
        client_id: env("GOOGLE_CLIENT_ID"),
        client_secret: env("GOOGLE_CLIENT_SECRET"),
        redirect_uri: redirectUri("google"),
        code_verifier: verifier ?? "",
      });
      const me = await getJson("https://openidconnect.googleapis.com/v1/userinfo", t.access_token);
      if (!me.sub) throw new Error("no sub");
      return { subject: String(me.sub) };
    },
  },
  {
    id: "kakao",
    label: "카카오",
    configured: () => !!env("KAKAO_REST_API_KEY"),
    authorize: ({ state }) =>
      q("https://kauth.kakao.com/oauth/authorize", {
        client_id: env("KAKAO_REST_API_KEY"),
        redirect_uri: redirectUri("kakao"),
        response_type: "code",
        state,
      }),
    async profile(code) {
      const t = await postForm("https://kauth.kakao.com/oauth/token", {
        grant_type: "authorization_code",
        client_id: env("KAKAO_REST_API_KEY"),
        redirect_uri: redirectUri("kakao"),
        code,
        ...(env("KAKAO_CLIENT_SECRET") ? { client_secret: env("KAKAO_CLIENT_SECRET") } : {}),
      });
      const me = await getJson("https://kapi.kakao.com/v2/user/me", t.access_token);
      if (me.id === undefined) throw new Error("no id");
      return { subject: String(me.id) };
    },
  },
  {
    id: "naver",
    label: "네이버",
    configured: () => !!(env("NAVER_CLIENT_ID") && env("NAVER_CLIENT_SECRET")),
    authorize: ({ state }) =>
      q("https://nid.naver.com/oauth2.0/authorize", {
        response_type: "code",
        client_id: env("NAVER_CLIENT_ID"),
        redirect_uri: redirectUri("naver"),
        state,
      }),
    async profile(code, state) {
      const t = await postForm("https://nid.naver.com/oauth2.0/token", {
        grant_type: "authorization_code",
        client_id: env("NAVER_CLIENT_ID"),
        client_secret: env("NAVER_CLIENT_SECRET"),
        code,
        state,
      });
      if (!t.access_token) throw new Error("no token");
      const me = await getJson("https://openapi.naver.com/v1/nid/me", t.access_token);
      const id = me?.response?.id;
      if (!id) throw new Error("no id");
      return { subject: String(id) };
    },
  },
];

// 개발용 가짜 제공자: DEV_AUTH=1 일 때만. 실서비스에서는 켜지 않는다.
const DEV_PROVIDER: Provider = {
  id: "dev",
  label: "Dev",
  configured: () => DEV_AUTH,
  authorize: ({ state }) => q(`${publicUrl()}/api/auth/dev/authorize`, { state }),
  async profile(code) {
    if (!code.startsWith("dev:") || code.length < 5) throw new Error("bad dev code");
    return { subject: code.slice(4) };
  },
};
const ALL = [...PROVIDERS, DEV_PROVIDER];
const provider = (id: string) => ALL.find((p) => p.id === id && p.configured());

// ---------- 임시 저장소 (단일 인스턴스 기준) ----------
interface PendingState {
  provider: string;
  verifier: string;
  userId: string | null;
  exp: number;
}
interface PendingExchange {
  userId: string;
  notice: string;
  exp: number;
}
const states = new Map<string, PendingState>();
const exchanges = new Map<string, PendingExchange>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of states) if (v.exp < now) states.delete(k);
  for (const [k, v] of exchanges) if (v.exp < now) exchanges.delete(k);
  for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
}, 60_000).unref();

// 단순 IP 제한 (분당 30회)
const hits = new Map<string, { n: number; reset: number }>();
function limited(req: FastifyRequest) {
  const now = Date.now();
  const h = hits.get(req.ip);
  if (!h || h.reset < now) {
    hits.set(req.ip, { n: 1, reset: now + 60_000 });
    return false;
  }
  return ++h.n > 30;
}

// ---------- 계정 ----------
const b64url = (b: Buffer) => b.toString("base64url");
const identitiesOf = (userId: string) =>
  db.prepare("SELECT provider, created_at FROM identities WHERE user_id = ? ORDER BY created_at").all(userId) as { provider: string; created_at: number }[];
const userById = (id: string) =>
  db.prepare("SELECT id, token, nickname, sun FROM users WHERE id = ?").get(id) as User | undefined;

/** 이 계정이 "비어 있는" 자동 생성 계정인지: 방이 전부 시작도 안 했고 소망도 없다. */
function isPristine(userId: string): boolean {
  const wishes = (db.prepare("SELECT COUNT(*) AS c FROM wishes WHERE user_id = ?").get(userId) as any).c;
  if (wishes > 0) return false;
  const rows = db.prepare("SELECT r.id, r.state, r.owner_id FROM rooms r JOIN members m ON m.room_id = r.id WHERE m.user_id = ?").all(userId) as any[];
  return rows.every((r) => {
    const cnt = (db.prepare("SELECT COUNT(*) AS c FROM members WHERE room_id = ?").get(r.id) as any).c;
    const st = JSON.parse(r.state);
    // 쓰면 total 이 줄어들므로 "아무것도 안 샀는지"도 함께 본다.
    return r.owner_id === userId && cnt === 1 && st.total === 0 && !st.clickLevel && !(st.counts ?? []).some((n: number) => n > 0);
  });
}

function deleteRoomRows(roomId: string) {
  db.prepare("DELETE FROM wishes WHERE room_id = ?").run(roomId);
  db.prepare("DELETE FROM members WHERE room_id = ?").run(roomId);
  db.prepare("DELETE FROM rooms WHERE id = ?").run(roomId);
}

/** from(비회원) 계정의 기록을 to(기존 소셜 계정)로 옮기고 from 을 지운다. */
function mergeUser(from: string, to: string) {
  const touched = (db.prepare("SELECT room_id AS id FROM members WHERE user_id = ?").all(from) as { id: string }[]).map((r) => r.id);
  releaseRooms(touched);
  const pristine = isPristine(from);
  db.exec("BEGIN");
  try {
    if (pristine) {
      for (const id of touched) deleteRoomRows(id);
    } else {
      db.prepare("UPDATE rooms SET owner_id = ? WHERE owner_id = ?").run(to, from);
      for (const id of touched) {
        const mine = db.prepare("SELECT contrib FROM members WHERE room_id = ? AND user_id = ?").get(id, from) as any;
        if (!mine) continue;
        const has = db.prepare("SELECT 1 FROM members WHERE room_id = ? AND user_id = ?").get(id, to);
        if (has) {
          db.prepare("UPDATE members SET contrib = contrib + ? WHERE room_id = ? AND user_id = ?").run(mine.contrib, id, to);
          db.prepare("DELETE FROM members WHERE room_id = ? AND user_id = ?").run(id, from);
        } else {
          db.prepare("UPDATE members SET user_id = ? WHERE room_id = ? AND user_id = ?").run(to, id, from);
        }
      }
      db.prepare("UPDATE wishes SET user_id = ? WHERE user_id = ?").run(to, from);
      const f = db.prepare("SELECT sun FROM users WHERE id = ?").get(from) as any;
      if (f?.sun) db.prepare("UPDATE users SET sun = sun + ? WHERE id = ?").run(f.sun, to);
      const cf = db.prepare("SELECT owned FROM cosmetics WHERE user_id = ?").get(from) as any;
      if (cf) {
        const ct = db.prepare("SELECT owned, equipped FROM cosmetics WHERE user_id = ?").get(to) as any;
        const owned = [...new Set<string>([...(ct ? JSON.parse(ct.owned) : ["basic"]), ...JSON.parse(cf.owned)])];
        db.prepare("INSERT INTO cosmetics (user_id, owned, equipped) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET owned = excluded.owned")
          .run(to, JSON.stringify(owned), ct?.equipped ?? "basic");
      }
    }
    db.prepare("DELETE FROM cosmetics WHERE user_id = ?").run(from);
    db.prepare("DELETE FROM users WHERE id = ?").run(from);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return !pristine;
}

/** 계정과 개인 데이터를 지운다. 다른 멤버가 있는 방은 가장 먼저 들어온 멤버에게 넘긴다. */
function deleteAccount(userId: string) {
  const owned = db.prepare("SELECT id FROM rooms WHERE owner_id = ?").all(userId) as { id: string }[];
  const member = db.prepare("SELECT room_id AS id FROM members WHERE user_id = ?").all(userId) as { id: string }[];
  releaseRooms([...new Set([...owned, ...member].map((r) => r.id))]);
  db.exec("BEGIN");
  try {
    for (const { id } of owned) {
      const next = db.prepare("SELECT user_id FROM members WHERE room_id = ? AND user_id != ? ORDER BY joined_at LIMIT 1").get(id, userId) as any;
      if (!next) deleteRoomRows(id);
      else db.prepare("UPDATE rooms SET owner_id = ? WHERE id = ?").run(next.user_id, id);
    }
    db.prepare("DELETE FROM members WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM wishes WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM cosmetics WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM identities WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ---------- 라우트 ----------
const me = (req: FastifyRequest) => {
  const t = req.headers["x-token"];
  return typeof t === "string" ? userByToken(t) : null;
};

export function registerAuth(app: FastifyInstance) {
  const fail = (msg: string) => `/?authError=${encodeURIComponent(msg)}`;

  app.get("/api/auth/providers", async () => ({
    providers: ALL.filter((p) => p.configured()).map((p) => ({ id: p.id, label: p.label, pending: process.env[`${p.id.toUpperCase()}_PENDING`] === "1" })),
  }));

  app.get("/api/auth/me", async (req, reply) => {
    const u = me(req);
    if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
    const ids = identitiesOf(u.id);
    return {
      nickname: u.nickname,
      guest: ids.length === 0,
      identities: ids.map((i) => ({ provider: i.provider, label: ALL.find((p) => p.id === i.provider)?.label ?? i.provider, at: i.created_at })),
      providers: ALL.filter((p) => p.configured()).map((p) => ({ id: p.id, label: p.label, pending: process.env[`${p.id.toUpperCase()}_PENDING`] === "1" })),
    };
  });

  app.post("/api/auth/:provider/start", async (req, reply) => {
    if (limited(req)) return reply.code(429).send({ error: "잠시 후 다시 시도해 주세요." });
    const p = provider((req.params as any).provider);
    if (!p) return reply.code(404).send({ error: "지원하지 않는 로그인 방식이에요." });
    const u = me(req);
    if (!u) return reply.code(401).send({ error: "세션이 없어요. 새로고침해 주세요." });
    const state = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(32));
    states.set(state, { provider: p.id, verifier, userId: u.id, exp: Date.now() + 10 * 60_000 });
    const challenge = p.pkce ? b64url(createHash("sha256").update(verifier).digest()) : undefined;
    return { url: p.authorize({ state, challenge }) };
  });

  // 개발용 가짜 로그인 화면
  if (DEV_AUTH) {
    console.warn("[auth] DEV_AUTH=1: 개발용 로그인이 켜져 있어요. 실서비스에서는 꺼야 해요.");
    app.get("/api/auth/dev/authorize", async (req, reply) => {
      const state = String((req.query as any).state ?? "");
      const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      reply.type("text/html; charset=utf-8").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>개발용 로그인</title>
<body style="font-family:system-ui;background:#0b1030;color:#fff;display:grid;place-items:center;height:100vh;margin:0">
<form method="get" action="/api/auth/dev/callback" style="background:#161c44;padding:28px;border-radius:16px;width:min(360px,90vw)">
<h2 style="margin:0 0 6px">개발용 로그인</h2><p style="color:#aab;font-size:14px;margin:0 0 14px">같은 이름으로 다시 로그인하면 같은 계정이에요.</p>
<input type="hidden" name="state" value="${esc(state)}"><input name="name" value="tester" maxlength="40" required style="width:100%;padding:12px;border-radius:10px;border:0;margin-bottom:12px;box-sizing:border-box">
<button style="width:100%;padding:12px;border:0;border-radius:10px;background:#ffcf6e;font-weight:800">계속하기</button></form>`);
    });
    app.get("/api/auth/dev/callback", async (req, reply) => {
      const { state, name } = req.query as any;
      return reply.redirect(`/api/auth/dev/callback-final?state=${encodeURIComponent(state)}&code=${encodeURIComponent("dev:" + name)}`);
    });
  }

  const callback = async (req: FastifyRequest, reply: any, id: string) => {
    if (limited(req)) return reply.redirect(fail("잠시 후 다시 시도해 주세요."));
    const query = req.query as Record<string, string>;
    const st = states.get(String(query.state ?? ""));
    states.delete(String(query.state ?? ""));
    if (!st || st.provider !== id || st.exp < Date.now()) return reply.redirect(fail("로그인 요청이 만료됐어요. 다시 시도해 주세요."));
    const p = provider(id);
    if (!p) return reply.redirect(fail("지원하지 않는 로그인 방식이에요."));
    if (query.error || !query.code) return reply.redirect(fail("로그인을 취소했어요."));
    let subject: string;
    try {
      subject = (await p.profile(query.code, query.state, st.verifier)).subject;
    } catch (e) {
      req.log.warn({ err: String(e), provider: id }, "oauth profile failed");
      return reply.redirect(fail("로그인에 실패했어요. 잠시 후 다시 시도해 주세요."));
    }

    const current = st.userId ? userById(st.userId) : undefined;
    const existing = db.prepare("SELECT user_id FROM identities WHERE provider = ? AND subject = ?").get(id, subject) as { user_id: string } | undefined;
    let userId: string;
    let notice: string;
    try {
      if (existing) {
        if (current && existing.user_id === current.id) {
          userId = current.id;
          notice = "이미 연결된 계정이에요.";
        } else if (current && identitiesOf(current.id).length > 0) {
          return reply.redirect(fail("이미 다른 계정에 연결된 소셜 계정이에요. 로그아웃한 뒤 그 계정으로 로그인해 주세요."));
        } else {
          // 비회원 상태에서 기존 계정으로 로그인: 이 브라우저의 기록을 합친다.
          const merged = current ? mergeUser(current.id, existing.user_id) : false;
          userId = existing.user_id;
          notice = merged ? "기존 계정으로 로그인했어요. 이 브라우저의 기록을 합쳤어요." : "로그인했어요.";
        }
      } else if (current) {
        db.prepare("INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?,?,?,?)").run(id, subject, current.id, Date.now());
        userId = current.id;
        notice = `${p.label} 계정을 연결했어요. 이제 다른 기기에서도 이어서 할 수 있어요.`;
      } else {
        const nu = createUser();
        db.prepare("INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?,?,?,?)").run(id, subject, nu.id, Date.now());
        userId = nu.id;
        notice = "가입했어요.";
      }
    } catch (e) {
      req.log.error({ err: String(e) }, "auth resolve failed");
      return reply.redirect(fail("계정을 처리하지 못했어요. 잠시 후 다시 시도해 주세요."));
    }
    const code = b64url(randomBytes(24));
    exchanges.set(code, { userId, notice, exp: Date.now() + 60_000 });
    return reply.redirect(`/?auth=${code}`);
  };
  for (const p of PROVIDERS) app.get(`/api/auth/${p.id}/callback`, (req, reply) => callback(req, reply, p.id));
  if (DEV_AUTH) app.get("/api/auth/dev/callback-final", (req, reply) => callback(req, reply, "dev"));

  app.post("/api/auth/exchange", async (req, reply) => {
    if (limited(req)) return reply.code(429).send({ error: "잠시 후 다시 시도해 주세요." });
    const code = String((req.body as any)?.code ?? "");
    const ex = exchanges.get(code);
    exchanges.delete(code); // 일회용
    if (!ex || ex.exp < Date.now()) return reply.code(400).send({ error: "로그인 정보가 만료됐어요. 다시 시도해 주세요." });
    const u = userById(ex.userId);
    if (!u) return reply.code(400).send({ error: "계정을 찾을 수 없어요." });
    return { token: u.token, notice: ex.notice };
  });

  // 모든 기기에서 로그아웃: 토큰을 새로 발급한다. 호출한 기기는 새 토큰을 받는다.
  app.post("/api/auth/logout-all", async (req, reply) => {
    const u = me(req);
    if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
    if (identitiesOf(u.id).length === 0) return reply.code(400).send({ error: "비회원은 이 기능을 쓸 수 없어요. 먼저 소셜 계정을 연결해 주세요." });
    const token = randomBytes(24).toString("hex");
    db.prepare("UPDATE users SET token = ? WHERE id = ?").run(token, u.id);
    return { ok: true };
  });

  app.post("/api/auth/delete", async (req, reply) => {
    const u = me(req);
    if (!u) return reply.code(401).send({ error: "로그인이 필요해요." });
    if ((req.body as any)?.confirm !== "삭제") return reply.code(400).send({ error: "확인 문구가 맞지 않아요." });
    deleteAccount(u.id);
    return { ok: true };
  });
}
