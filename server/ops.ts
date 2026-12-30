// 운영(배포)용 설정: 헬스체크, 보안 헤더, SQLite 백업.
import type { FastifyInstance } from "fastify";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { db } from "./db.js";

const DB_PATH = process.env.DB_PATH ?? "data/sunrise.db";
const publicUrl = () => (process.env.PUBLIC_URL ?? "").trim().replace(/\/$/, "");

/** 프록시(Railway, Cloudflare 등) 뒤에서 실제 클라이언트 IP 를 쓰려면 true. */
export const trustProxy = process.env.TRUST_PROXY === "1" || !!process.env.RAILWAY_ENVIRONMENT;

function csp(): string {
  const pub = publicUrl();
  const ws = pub.startsWith("https://") ? pub.replace("https://", "wss://") : pub.startsWith("http://") ? pub.replace("http://", "ws://") : "";
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // 컴포넌트가 style 속성을 쓴다
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${ws}`.trim(),
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function registerOps(app: FastifyInstance) {
  const https = publicUrl().startsWith("https://");
  const policy = csp();

  app.get("/healthz", async (_req, reply) => {
    try {
      db.prepare("SELECT 1").get();
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("Content-Security-Policy", policy);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (https) reply.header("Strict-Transport-Security", "max-age=31536000");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    else if (req.url.startsWith("/assets/")) reply.header("Cache-Control", "public, max-age=31536000, immutable"); // 해시 파일명
    return payload;
  });
}

/** SQLite 를 주기적으로 같은 볼륨의 backups/ 에 복사한다 (VACUUM INTO). 기본 6시간, 14개 보관. */
export function startBackups() {
  const everyMin = Number(process.env.BACKUP_INTERVAL_MIN ?? 360);
  if (!everyMin) return;
  const keep = Number(process.env.BACKUP_KEEP ?? 14);
  const dir = join(dirname(DB_PATH), "backups");
  const run = () => {
    try {
      mkdirSync(dir, { recursive: true });
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
      const file = join(dir, `sunrise-${stamp}.db`);
      if (!existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const all = readdirSync(dir).filter((f) => /^sunrise-\d{8}-\d{4}\.db$/.test(f)).sort();
      for (const f of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(dir, f), { force: true });
    } catch (e) {
      console.error("[backup] 실패:", e);
    }
  };
  setTimeout(run, Number(process.env.BACKUP_FIRST_MS ?? 60_000)).unref();
  setInterval(run, everyMin * 60_000).unref();
}
