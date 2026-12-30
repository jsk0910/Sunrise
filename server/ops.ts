// 운영(배포)용 설정: 헬스체크, 보안 헤더, SQLite 백업.
import type { FastifyInstance } from "fastify";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { db } from "./db.js";

const DB_PATH = process.env.DB_PATH?.trim() || "data/sunrise.db";

/** 숫자 환경변수. 비어 있거나 숫자가 아니면 기본값 (배포 화면에서 빈 값으로 남겨 둔 경우 대비). */
function num(name: string, fallback: number): number {
  const raw = (process.env[name] ?? "").trim();
  if (raw === "") return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? v : fallback;
}
const publicUrl = () => (process.env.PUBLIC_URL ?? "").trim().replace(/\/$/, "");

/** 프록시(Railway, Cloudflare 등) 뒤에서 실제 클라이언트 IP 를 쓰려면 true. */
export const trustProxy = process.env.TRUST_PROXY === "1" || !!process.env.RAILWAY_ENVIRONMENT;

/** AdSense 설정. 형식이 맞는 값만 켜진다(주입 방지). */
export function adsenseConfig(): { client: string; slot: string } | null {
  const client = (process.env.ADSENSE_CLIENT ?? "").trim();
  const slot = (process.env.ADSENSE_SLOT ?? "").trim();
  return /^ca-pub-\d{8,20}$/.test(client) && /^\d{5,20}$/.test(slot) ? { client, slot } : null;
}

function csp(): string {
  const ads = !!adsenseConfig();
  const pub = publicUrl();
  const ws = pub.startsWith("https://") ? pub.replace("https://", "wss://") : pub.startsWith("http://") ? pub.replace("http://", "ws://") : "";
  return [
    "default-src 'self'",
    ads
      ? "script-src 'self' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.adtrafficquality.google https://www.googletagservices.com https://www.google.com"
      : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // 컴포넌트가 style 속성을 쓴다
    ads ? "img-src 'self' data: blob: https:" : "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${ws}${ads ? " https://pagead2.googlesyndication.com https://*.google.com https://*.adtrafficquality.google https://*.doubleclick.net" : ""}`.trim(),
    ...(ads ? ["frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.adtrafficquality.google"] : []),
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export interface DonateLink {
  label: string;
  url: string;
}

/**
 * DONATE_LINKS="라벨|https://주소;라벨2|https://주소2" 형식. https 주소만 받는다.
 * (javascript: 등 다른 스킴이나 형식이 틀린 항목은 조용히 버린다)
 */
export function parseDonateLinks(raw: string): DonateLink[] {
  const out: DonateLink[] = [];
  for (const part of raw.split(/[\n;]+/)) {
    const t = part.trim();
    if (!t) continue;
    const i = t.indexOf("|");
    const label = (i >= 0 ? t.slice(0, i) : "후원하기").trim().slice(0, 20) || "후원하기";
    const url = (i >= 0 ? t.slice(i + 1) : t).trim();
    try {
      const u = new URL(url);
      if (u.protocol === "https:") out.push({ label, url: u.toString() });
    } catch {
      /* 잘못된 주소는 무시 */
    }
    if (out.length >= 5) break;
  }
  return out;
}

export function registerOps(app: FastifyInstance) {
  const donate = parseDonateLinks(process.env.DONATE_LINKS ?? "");
  const donateMessage = (process.env.DONATE_MESSAGE ?? "").trim().slice(0, 120);
  // 공개 설정. 비밀값은 절대 넣지 않는다.
  const adsense = adsenseConfig();
  const contact = (process.env.CONTACT_EMAIL ?? "").trim().slice(0, 100);
  app.get("/api/config", async () => ({ donate, donateMessage, adsense, contact }));
  // 소유권 확인 단계에서는 광고 단위(SLOT)가 아직 없으므로 ads.txt 는 CLIENT 만으로 제공한다.
  const adsClient = (process.env.ADSENSE_CLIENT ?? "").trim();
  app.get("/ads.txt", async (_req, reply) =>
    /^ca-pub-\d{8,20}$/.test(adsClient)
      ? reply.type("text/plain").send(`google.com, ${adsClient.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n`)
      : reply.code(404).send("not found"),
  );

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
  const everyMin = num("BACKUP_INTERVAL_MIN", 360); // 0 이면 끈다
  if (!everyMin) return;
  const keep = Math.max(1, Math.floor(num("BACKUP_KEEP", 14))); // 최소 1개는 남긴다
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
  setTimeout(run, num("BACKUP_FIRST_MS", 60_000)).unref();
  setInterval(run, everyMin * 60_000).unref();
}
