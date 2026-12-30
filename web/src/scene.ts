// 동해 일출 장면. 진행도(0~1)와 보유 도구 수에 따라 하늘, 바다, 사물이 변한다.

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// [진행도, 하늘 위, 하늘 아래(수평선 쪽)]
const SKY: [number, RGB, RGB][] = [
  [0.0, hex("#04060f"), hex("#0a1230")],
  [0.1, hex("#070d26"), hex("#16295a")],
  [0.25, hex("#0e1a48"), hex("#2f4780")],
  [0.5, hex("#26286a"), hex("#9a4f8c")],
  [0.75, hex("#47306f"), hex("#e5694a")],
  [0.9, hex("#6a3c74"), hex("#ff9c4d")],
  [1.0, hex("#3f79c4"), hex("#ffd98a")],
];

function skyAt(v: number): [RGB, RGB] {
  for (let i = 1; i < SKY.length; i++) {
    if (v <= SKY[i][0]) {
      const [p0, t0, b0] = SKY[i - 1];
      const [p1, t1, b1] = SKY[i];
      const k = (v - p0) / (p1 - p0);
      return [mix(t0, t1, k), mix(b0, b1, k)];
    }
  }
  return [SKY[SKY.length - 1][1], SKY[SKY.length - 1][2]];
}

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }
interface Gull { x: number; y: number; speed: number; phase: number; scale: number }

export interface SceneInput {
  progress: number; // 0~1
  counts: number[];
  ended: boolean;
}

export class Scene {
  skin = "basic";
  private reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private effectColor = "255,220,145";
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private t = 0;
  private last = 0;
  private stars: { x: number; y: number; r: number; tw: number }[] = [];
  private sand = Array.from({ length: 1800 }, (_, i) => {
    const rnd = mulberry(i * 17 + 91);
    return { x: rnd(), y: rnd(), light: rnd(), size: 0.4 + rnd() * 0.9 };
  });
  private sparks: Spark[] = [];
  private gulls: Gull[] = [];
  private wishList: { text: string; mine: boolean; priv: boolean }[] = [];
  private shooters: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  private endT = 0;
  private spin = 0;
  private spinV = 0.25;
  private pulse = 0;
  private shownV = 0;
  input: SceneInput = { progress: 0, counts: [], ended: false };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    const rnd = mulberry(7);
    for (let i = 0; i < 160; i++) this.stars.push({ x: rnd(), y: rnd() * 0.58, r: 0.4 + rnd() * 1.4, tw: rnd() * 6 });
    for (let i = 0; i < 24; i++) this.gulls.push({ x: rnd(), y: 0.12 + rnd() * 0.3, speed: 0.01 + rnd() * 0.02, phase: rnd() * 6, scale: 0.7 + rnd() * 0.8 });
    window.addEventListener("resize", () => this.resize());
    this.resize();
    requestAnimationFrame((ts) => this.frame(ts));
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w * this.dpr;
    this.canvas.height = this.h * this.dpr;
    this.canvas.style.width = this.w + "px";
    this.canvas.style.height = this.h + "px";
  }

  /** 태양(클릭 대상)의 화면상 위치. */
  sunPos() {
    const horizon = this.horizonY();
    const R = this.sunR();
    const k = smooth(0.55, 1, this.shownV);
    return { x: this.w * 0.5, y: horizon + R * 1.4 - k * R * 3.4, r: R };
  }
  /** 세로로 긴 화면에서는 하단 패널을 피해 수평선을 위로 올린다. */
  private horizonY() {
    return this.h * (this.w < 760 ? 0.4 : 0.6);
  }
  /**
   * 소품을 놓을 수 있는 가로 구간. 데스크톱은 왼쪽 절벽(소나무)과 오른쪽 도구 패널에 가려지지 않는 바다,
   * 모바일은 패널이 아래에 있으니 가로 전체.
   */
  private stage() {
    const small = this.w < 760;
    return small ? { x0: this.w * 0.06, x1: this.w * 0.94 } : { x0: this.w * 0.17, x1: this.w * 0.68 };
  }
  private sunR() {
    return Math.min(this.w, this.h) * 0.11;
  }

  burst(x: number, y: number, n = 6) {
    this.pulse = this.reduced.matches ? 0 : 0.45;
    if (this.reduced.matches) n = Math.min(n, 2);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const s = 60 + Math.random() * 140;
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.7 + Math.random() * 0.6, size: 1.5 + Math.random() * 2.5 });
    }
    if (this.sparks.length > 220) this.sparks.splice(0, this.sparks.length - 220);
  }

  toolBurst(id: string) {
    this.effectColor = id === "ritual" ? "255,205,120" : id === "solidarity" ? "165,215,255" : "255,225,170";
    const n = id === "ritual" ? 35 : id === "solidarity" ? 20 : 50;
    const p = this.sunPos();
    this.burst(p.x, this.horizonY() * 0.65, n);
    if (id === "solidarity" && !this.reduced.matches) {
      this.burst(p.x - this.w * 0.15, this.horizonY() * 0.75, n);
      this.burst(p.x + this.w * 0.15, this.horizonY() * 0.75, n);
    }
  }

  setWishes(list: { text: string; mine: boolean; priv?: boolean }[]) {
    this.wishList = list.slice(0, 60).map((w) => ({ text: w.text, mine: w.mine, priv: !!w.priv }));
  }

  /** 소망 태양을 손가락/마우스로 돌린다. */
  drag(dx: number) {
    this.spin += dx * 0.008;
    this.spinV = dx * 0.4;
  }

  private frame(ts: number) {
    const dt = Math.min(0.1, (ts - this.last) / 1000 || 0.016);
    this.last = ts;
    this.t += dt;
    // 진행도는 부드럽게 따라간다
    this.shownV += (this.input.progress - this.shownV) * Math.min(1, dt * 2.5);
    if (Math.abs(this.input.progress - this.shownV) < 0.0005) this.shownV = this.input.progress;
    this.pulse = Math.max(0, this.pulse - dt * 4);
    if (this.input.ended && this.shownV > 0.98) this.endT += dt;
    else this.endT = 0;
    this.spin += this.spinV * dt;
    this.spinV += (0.25 - this.spinV) * Math.min(1, dt * 1.5);
    this.draw(dt);
    requestAnimationFrame((t) => this.frame(t));
  }

  private draw(dt: number) {
    const { ctx, w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = this.shownV;
    const [top, bot] = skyAt(v);
    const horizon = this.horizonY();
    const counts = this.input.counts;
    const c = (i: number) => counts[i] ?? 0;

    // 하늘
    const g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, css(top));
    g.addColorStop(1, css(bot));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, horizon + 1);

    // 별
    const starA = clamp(1 - v * 1.5);
    if (starA > 0.01) {
      for (const s of this.stars) {
        const tw = 0.6 + 0.4 * Math.sin(this.t * 1.5 + s.tw);
        const color = this.skin === "gold" ? "255,212,119" : this.skin === "blue" ? "158,220,255" : this.skin === "flower" ? "255,193,220" : "255,255,240";
        ctx.fillStyle = `rgba(${color},${starA * (this.reduced.matches ? 0.8 : tw)})`;
        if (this.skin !== "basic" && s.r > 1.2) {
          ctx.font = `${s.r * 6}px system-ui`;
          ctx.fillText(this.skin === "flower" ? "✿" : this.skin === "gold" ? "✧" : "✦", s.x * w, s.y * this.horizonY());
          continue;
        }
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * this.horizonY(), s.r, 0, 7);
        ctx.fill();
      }
    }

    // 별똥별 (밤에만 가끔)
    if (starA > 0.3 && Math.random() < dt * 0.14 && this.shooters.length < 2) {
      const sx = w * (0.15 + Math.random() * 0.6);
      this.shooters.push({ x: sx, y: h * (0.04 + Math.random() * 0.2), vx: -(260 + Math.random() * 160), vy: 120 + Math.random() * 80, life: 0 });
    }
    for (let i = this.shooters.length - 1; i >= 0; i--) {
      const m = this.shooters[i];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.life > 0.9) {
        this.shooters.splice(i, 1);
        continue;
      }
      const a = Math.sin((m.life / 0.9) * Math.PI) * starA;
      const tl = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 0.16, m.y - m.vy * 0.16);
      tl.addColorStop(0, `rgba(255,255,245,${a})`);
      tl.addColorStop(1, "rgba(255,255,245,0)");
      ctx.strokeStyle = tl;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x - m.vx * 0.16, m.y - m.vy * 0.16);
      ctx.stroke();
    }

    // 달 — 밤에는 높이 떠 있다가 새벽이 오면 서서히 바다 너머로 진다
    const moonK = smooth(0, 0.5, v);
    const moonA = 1 - smooth(0.22, 0.5, v) * 0.85;
    const moonR = Math.min(w, h) * 0.055;
    const mx = w * (0.6 - 0.36 * moonK);
    const myStart = Math.max(h * 0.2, w < 760 ? 190 : 0);
    const my = myStart + (horizon + moonR * 1.6 - myStart) * Math.pow(moonK, 1.35);
    if (moonK < 0.999) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, horizon);
      ctx.clip();
      const mh = ctx.createRadialGradient(mx, my, moonR * 0.8, mx, my, moonR * 4.2);
      mh.addColorStop(0, `rgba(190,205,255,${0.35 * moonA})`);
      mh.addColorStop(1, "rgba(190,205,255,0)");
      ctx.fillStyle = mh;
      ctx.fillRect(mx - moonR * 5, my - moonR * 5, moonR * 10, moonR * 10);
      const mg = ctx.createRadialGradient(mx - moonR * 0.3, my - moonR * 0.3, moonR * 0.1, mx, my, moonR);
      mg.addColorStop(0, `rgba(250,248,236,${moonA})`);
      mg.addColorStop(1, `rgba(205,212,228,${moonA})`);
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, moonR, 0, 7);
      ctx.fill();
      ctx.fillStyle = `rgba(120,130,160,${0.16 * moonA})`;
      for (const [dx, dy, rr] of [[-0.35, -0.2, 0.22], [0.25, 0.1, 0.3], [-0.1, 0.45, 0.16], [0.4, -0.4, 0.12]]) {
        ctx.beginPath();
        ctx.arc(mx + dx * moonR, my + dy * moonR, rr * moonR, 0, 7);
        ctx.fill();
      }
      ctx.restore();
    }

    // 수평선 노을 번짐
    const glowK = smooth(0.08, 0.9, v);
    if (glowK > 0) {
      const gl = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, w * (0.35 + glowK * 0.45));
      const warm: RGB = v < 0.4 ? hex("#4a7bd8") : v < 0.75 ? hex("#ff7a5a") : hex("#ffc060");
      gl.addColorStop(0, css(warm, 0.55 * glowK + 0.1 * clamp(c(6) / 10)));
      gl.addColorStop(1, css(warm, 0));
      ctx.fillStyle = gl;
      ctx.fillRect(0, horizon - h * 0.45, w, h * 0.45);
    }

    // 구름 (진행 0.2 이후, 새벽 구름 도구로 늘어남). 아랫면에 노을빛이 든다.
    if (v > 0.2 || c(5) > 0) {
      const n = 3 + vis(c(5), 10, 8);
      const warm: RGB = v < 0.4 ? hex("#7a8fe0") : v < 0.75 ? hex("#ff8a6a") : hex("#ffd08a");
      const cTop = mix(bot, hex("#ffffff"), 0.4);
      const cLit = mix(cTop, warm, glowK * 0.9);
      const ca = 0.14 + 0.5 * smooth(0.2, 0.8, v);
      for (let i = 0; i < n; i++) {
        const base = (i * 0.173 + this.t * (0.004 + (i % 3) * 0.002)) % 1.3;
        const cx = (base - 0.15) * w;
        const cy = horizon * (0.25 + ((i * 0.37) % 0.55));
        this.cloud(cx, cy, 40 + (i % 4) * 22, cTop, cLit, ca);
      }
    }

    // 해 (일출 후에는 소망이 붙은 태양 모형으로 전환된다)
    const base = this.sunPos();
    const morph = this.input.ended ? easeInOut(clamp((this.endT - 1.2) / 3)) : 0;
    const R2 = base.r * (w < 760 ? 1.9 : 1.9);
    const gy = Math.max(horizon * 0.55, (w < 760 ? 160 : 100) + R2);
    const sp = {
      x: base.x,
      y: base.y + (gy - base.y) * morph,
      r: base.r + (R2 - base.r) * morph,
    };
    const sunVis = smooth(0.5, 0.8, v);
    const seedHalo = clamp(c(7) / 8);
    if (sunVis > 0) {
      // 광배
      const hr = sp.r * (3 + this.pulse * 0.5 + seedHalo * 2.5);
      const hg = ctx.createRadialGradient(sp.x, sp.y, sp.r * 0.6, sp.x, sp.y, hr);
      hg.addColorStop(0, `rgba(255,190,90,${0.55 * sunVis})`);
      hg.addColorStop(1, "rgba(255,150,60,0)");
      ctx.fillStyle = hg;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillRect(0, 0, w, horizon);
      ctx.globalCompositeOperation = "source-over";
      if (v >= 1 || seedHalo > 0) this.rays(sp.x, sp.y, sp.r, 0.25 + seedHalo * 0.4 + morph * 0.3);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, horizon);
      ctx.clip();
      const r = sp.r * (1 + this.pulse * 0.06);
      const sg = ctx.createRadialGradient(sp.x - r * 0.2, sp.y - r * 0.2, r * 0.1, sp.x, sp.y, r);
      sg.addColorStop(0, "#fff4c8");
      sg.addColorStop(0.6, "#ffc65a");
      sg.addColorStop(1, v > 0.95 ? "#ffb347" : "#ff7a3a");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, 7);
      ctx.fill();
      ctx.restore();
      // 태양의 씨앗: 해 주위를 도는 작은 불씨, 최대 12개
      const seeds = vis(c(7), 12, 8);
      for (let i = 0; i < seeds; i++) {
        const a = this.t * (0.5 + (i % 3) * 0.12) + i * ((Math.PI * 2) / Math.max(1, seeds));
        const orb = sp.r * (1.45 + (i % 3) * 0.28);
        const sx = sp.x + Math.cos(a) * orb;
        const sy = sp.y + Math.sin(a) * orb * 0.55;
        if (sy > horizon) continue;
        const sgl = ctx.createRadialGradient(sx, sy, 0, sx, sy, 9);
        sgl.addColorStop(0, `rgba(255,230,150,${0.9 * sunVis * (1 - morph)})`);
        sgl.addColorStop(1, "rgba(255,200,100,0)");
        ctx.fillStyle = sgl;
        ctx.fillRect(sx - 9, sy - 9, 18, 18);
      }
      if (morph > 0) this.globe(sp.x, sp.y, sp.r, morph);
    } else {
      // 아직 해가 없을 때도 클릭 힌트가 되는 은은한 불씨
      const r = sp.r * 0.5 * (1 + this.pulse * 0.15);
      const eg = ctx.createRadialGradient(sp.x, horizon, 0, sp.x, horizon, r * 2.4);
      eg.addColorStop(0, `rgba(255,200,120,${0.25 + 0.15 * Math.sin(this.t * 2) + this.pulse * 0.3})`);
      eg.addColorStop(1, "rgba(255,160,80,0)");
      ctx.fillStyle = eg;
      ctx.fillRect(sp.x - r * 3, horizon - r * 3, r * 6, r * 3);
    }

    // 바다
    const seaTop = mix(bot, hex("#06142c"), 0.55);
    const seaBot = mix(top, hex("#030a18"), 0.7);
    const sg2 = ctx.createLinearGradient(0, horizon, 0, h);
    sg2.addColorStop(0, css(seaTop));
    sg2.addColorStop(1, css(seaBot));
    ctx.fillStyle = sg2;
    ctx.fillRect(0, horizon, w, h - horizon);

    // 달 반사
    if (my < horizon && moonA > 0.2) {
      const ma = moonA * 0.5 * (1 - smooth(0.7, 1, (my - myStart) / (horizon - myStart)));
      for (let i = 0; i < 28; i++) {
        const yy = horizon + 6 + i * ((h - horizon) / 40);
        const sp2 = 4 + i * 1.8;
        const jit = Math.sin(this.t * 1.8 + i * 1.3) * sp2 * 0.5;
        ctx.fillStyle = `rgba(200,215,255,${Math.max(0, ma * (1 - i / 28) * (0.4 + 0.4 * Math.sin(this.t * 2.5 + i)))})`;
        ctx.fillRect(mx + jit - sp2, yy, sp2 * 2, 2);
      }
    }

    // 수평선 빛줄기(수평선 문)
    if (c(6) > 0 || v > 0.4) {
      ctx.fillStyle = `rgba(255,220,160,${0.15 + 0.5 * smooth(0.4, 1, v) + clamp(c(6) / 20) * 0.3})`;
      ctx.fillRect(0, horizon - 1, w, 2);
      // 수평선 문: 수가 늘수록 해 양옆으로 빛의 문이 넓게 열린다
      const gate = vis(c(6), 10, 7) / 10;
      if (gate > 0) {
        const gw = w * (0.08 + 0.34 * gate);
        const gg = ctx.createLinearGradient(w / 2 - gw, 0, w / 2 + gw, 0);
        gg.addColorStop(0, "rgba(255,225,170,0)");
        gg.addColorStop(0.5, `rgba(255,235,190,${0.35 + 0.4 * gate})`);
        gg.addColorStop(1, "rgba(255,225,170,0)");
        ctx.fillStyle = gg;
        ctx.fillRect(w / 2 - gw, horizon - 4, gw * 2, 5);
      }
    }

    // 해 반사
    const refl = smooth(0.55, 0.9, v) * 0.8 + (v >= 1 ? 0.2 : 0);
    if (refl > 0) {
      for (let i = 0; i < 46; i++) {
        const yy = horizon + 6 + i * ((h - horizon) / 46);
        const spread = 6 + i * 3.2;
        const jitter = Math.sin(this.t * 2.2 + i * 1.7) * spread * 0.6;
        const a = refl * (1 - i / 46) * (0.35 + 0.35 * Math.sin(this.t * 3 + i));
        ctx.fillStyle = `rgba(255,215,140,${Math.max(0, a)})`;
        ctx.fillRect(w / 2 + jitter - spread, yy, spread * 2, 2.2);
      }
    }

    // 파도선 (파도 발전기가 늘수록 반짝)
    const sparkle = clamp(c(3) / 12);
    for (let i = 0; i < 14; i++) {
      const y = horizon + (i + 1) * ((h - horizon) / 15);
      ctx.strokeStyle = `rgba(190,215,255,${0.05 + 0.05 * (i / 14) + sparkle * 0.08})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const yy = y + Math.sin(x * 0.012 + this.t * (0.6 + i * 0.05) + i) * (1 + i * 0.35);
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }

    // 촛대바위(동해의 바위섬)
    {
      const rim = smooth(0.4, 1, v);
      const rock = css(mix(seaTop, hex("#02050c"), 0.8));
      const small = w < 760;
      this.stack(w * (small ? 0.62 : 0.3), horizon + 26, h * (small ? 0.07 : 0.115), w * (small ? 0.05 : 0.034), rock, rim, 11);
      this.stack(w * (small ? 0.7 : 0.355), horizon + 20, h * (small ? 0.045 : 0.07), w * (small ? 0.035 : 0.024), rock, rim, 23);
      this.stack(w * (small ? 0.56 : 0.265), horizon + 16, h * (small ? 0.03 : 0.045), w * (small ? 0.03 : 0.02), rock, rim, 5);
    }

    // 바다 반짝임
    if (v > 0.5) {
      const ga = smooth(0.5, 0.95, v);
      for (let i = 0; i < 46; i++) {
        const k = (i * 0.6180339) % 1;
        const gx = w * (0.5 + (k - 0.5) * (0.35 + ((i * 0.37) % 0.5)));
        const gy = horizon + 8 + ((i * 0.7311) % 1) * (h - horizon) * 0.85;
        const tw = Math.pow(Math.max(0, Math.sin(this.t * (1.4 + (i % 5) * 0.3) + i * 2.1)), 10);
        if (tw < 0.05) continue;
        ctx.fillStyle = `rgba(255,236,190,${0.8 * tw * ga})`;
        ctx.fillRect(gx - 5 * tw, gy, 10 * tw, 1.6);
      }
    }

    // 무대(가려지지 않는 구간) 안에 소품을 배치한다.
    const st = this.stage();
    const sw = st.x1 - st.x0;
    const small = w < 760;

    // 어선: 도구 수에 따라 최대 14척, 앞줄일수록 크게
    const boats = vis(c(1), 14, 10);
    for (let i = 0; i < boats; i++) {
      const row = i % 4;
      const bx = st.x0 + sw * ((i * 0.381966 + row * 0.11) % 1);
      const by = horizon + (small ? 8 : 12) + row * (small ? 10 : 15);
      this.boat(bx, by + Math.sin(this.t * 1.2 + i) * 1.5, 0.6 + row * 0.14);
    }

    // 파도 발전기: 바다 위 부표 불빛, 최대 10개
    const buoys = vis(c(3), 10, 8);
    for (let i = 0; i < buoys; i++) {
      const bx = st.x0 + sw * ((i * 0.618 + 0.07) % 1);
      const by = horizon + (small ? 16 : 30) + (i % 3) * (small ? 9 : 14) + Math.sin(this.t * 1.6 + i * 1.7) * 2;
      const pulse = 0.55 + 0.45 * Math.sin(this.t * 2.4 + i);
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, 12);
      bg.addColorStop(0, `rgba(150,230,255,${0.85 * pulse})`);
      bg.addColorStop(1, "rgba(150,230,255,0)");
      ctx.fillStyle = bg;
      ctx.fillRect(bx - 12, by - 12, 24, 24);
      ctx.fillStyle = "#06101c";
      ctx.fillRect(bx - 2, by - 1, 4, 5);
    }

    // 등대: 수가 늘면 더 높아지고 빛줄기가 늘어난다(10개, 25개). 데스크톱은 가려지지 않는 오른쪽 바위에 선다.
    if (c(2) > 0) {
      const lx = small ? w * 0.14 : st.x1 - 30;
      const beams = 1 + (c(2) >= 10 ? 1 : 0) + (c(2) >= 25 ? 1 : 0);
      this.lighthouse(lx, horizon, Math.min(1.5, 0.85 + c(2) * 0.03), small ? 1 : -1, beams);
    }

    // 해돋이 제단: 모닥불이 바다 가장자리를 따라 최대 8개
    const braziers = vis(c(4), 8, 6);
    for (let i = 0; i < braziers; i++) {
      const x = st.x0 + sw * (0.05 + (i / Math.max(1, 7)) * 0.9);
      const fl = 0.6 + 0.4 * Math.sin(this.t * 6 + i * 2);
      const fg = ctx.createRadialGradient(x, horizon + 6, 0, x, horizon + 6, 14);
      fg.addColorStop(0, `rgba(255,170,70,${0.7 * fl})`);
      fg.addColorStop(1, "rgba(255,150,50,0)");
      ctx.fillStyle = fg;
      ctx.fillRect(x - 14, horizon - 8, 28, 28);
      ctx.fillStyle = `rgba(255,200,110,${0.9 * fl})`;
      ctx.beginPath();
      ctx.arc(x, horizon + 6, 2 + fl, 0, 7);
      ctx.fill();
    }

    // 갈매기
    const gullN = Math.min(this.gulls.length, vis(c(0), 24, 14));
    for (let i = 0; i < gullN; i++) {
      const gl = this.gulls[i];
      gl.x += gl.speed * dt;
      if (gl.x > 1.1) gl.x = -0.1;
      this.gull(gl.x * w, gl.y * h + Math.sin(this.t * 0.8 + gl.phase) * 8, gl.scale, this.t * 5 + gl.phase, v);
    }

    // 불꽃
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life > s.max) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 120 * dt;
      const a = 1 - s.life / s.max;
      ctx.fillStyle = `rgba(${this.effectColor},${a * 0.8})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * a + 0.5, 0, 7);
      ctx.fill();
    }


    // 전경 모래사장과 절벽, 비네트
    this.beach(v);
    this.cliff(smooth(0.4, 1, v));
    const vg = ctx.createRadialGradient(w / 2, h * 0.5, Math.min(w, h) * 0.45, w / 2, h * 0.5, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, `rgba(2,4,12,${0.5 - 0.22 * smooth(0.5, 1, v)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  /** 완만한 사선 해안, 젖은 모래와 얇은 포말. 모바일은 패널 위에 물가를 남긴다. */
  private beach(v: number) {
    const { ctx, w, h } = this;
    const small = w < 760;
    const night = hex("#38465d"), daylight = hex("#c5b69a");
    const sandColor = mix(night, daylight, smooth(0.1, 1, v));
    const time = this.reduced.matches ? 0 : this.t;
    const shore = (x: number) => h * ((small ? 0.50 : 0.79) + x / w * (small ? 0.035 : 0.10)
      + Math.sin(x / w * 3.2 + 0.4) * 0.015);
    const wave = (x: number) => Math.sin(time * 0.65 + x / w * 2.5) * (small ? 3 : 6);
    const edge = (offset: number, animated = false) => {
      ctx.beginPath();
      for (let x = 0; x <= w + 16; x += 16) {
        const y = shore(x) + offset + (animated ? wave(x) : 0);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    };
    ctx.save();
    edge(-8);
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.clip();
    const gradient = ctx.createLinearGradient(0, h * (small ? 0.5 : 0.78), 0, h);
    gradient.addColorStop(0, css(mix(sandColor, hex("#172b42"), 0.55)));
    gradient.addColorStop(small ? 0.18 : 0.24, css(sandColor));
    gradient.addColorStop(1, css(mix(sandColor, hex("#a39481"), 0.2)));
    ctx.fillStyle = gradient; ctx.fillRect(0, h * 0.48, w, h);
    // Stable grains, generated once: no flickering noise on each frame.
    for (const grain of this.sand) {
      const x = grain.x * w, y = h * (small ? 0.49 : 0.77) + grain.y * h * (small ? 0.51 : 0.23);
      ctx.fillStyle = grain.light > 0.5 ? `rgba(245,231,204,${0.08 + v * 0.1})` : "rgba(17,25,38,0.16)";
      ctx.fillRect(x, y, grain.size, grain.size * 0.65);
    }
    // Thin bands of wet sand follow the same shoreline as the water.
    edge(8, true); ctx.strokeStyle = css(mix(sandColor, hex("#12293c"), 0.5), 0.5); ctx.lineWidth = 19; ctx.stroke();
    const reflection = ctx.createRadialGradient(w * 0.5, shore(w * 0.5), 0, w * 0.5, shore(w * 0.5), w * 0.4);
    reflection.addColorStop(0, v > 0.5 ? `rgba(255,211,150,${0.08 + v * 0.12})` : "rgba(183,208,244,0.12)");
    reflection.addColorStop(1, "rgba(210,220,240,0)");
    edge(12); ctx.strokeStyle = reflection; ctx.lineWidth = 22; ctx.stroke();
    ctx.restore();
    // Broken, translucent foam instead of a bright solid outline.
    ctx.save();
    ctx.setLineDash([23, 6, 45, 12, 9, 4]);
    ctx.lineDashOffset = -time * 2;
    edge(-3, true); ctx.strokeStyle = `rgba(210,226,235,${0.18 + v * 0.2})`; ctx.lineWidth = 2; ctx.stroke();
    edge(-9, true); ctx.strokeStyle = `rgba(193,216,233,${0.06 + v * 0.08})`; ctx.lineWidth = 4; ctx.stroke();
    ctx.restore();
  }

  /** 바다 위로 솟은 바위. 해가 있는 쪽 가장자리에 노을빛이 든다. */
  private stack(x: number, y: number, hgt: number, wd: number, fill: string, rim: number, seed: number) {
    const { ctx } = this;
    const r = mulberry(seed);
    const L: [number, number][] = [[x - wd * 0.62, y]];
    const R: [number, number][] = [];
    const n = 7;
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      L.push([x - wd * (0.5 - 0.2 * k) + (r() - 0.5) * wd * 0.2, y - hgt * k]);
      R.push([x + wd * (0.5 - 0.22 * k) + (r() - 0.5) * wd * 0.2, y - hgt * k]);
    }
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(L[0][0], L[0][1]);
    for (const p of L.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.lineTo(x + (r() - 0.5) * wd * 0.15, y - hgt * 1.05);
    for (const p of R.reverse()) ctx.lineTo(p[0], p[1]);
    ctx.lineTo(x + wd * 0.66, y);
    ctx.closePath();
    ctx.fill();
    if (rim > 0.02) {
      ctx.strokeStyle = `rgba(255,170,100,${0.45 * rim})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + (r() - 0.5) * 0.1, y - hgt * 1.05);
      for (const p of R) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    }
    // 물에 비친 그림자
    const sg = ctx.createLinearGradient(0, y, 0, y + hgt * 0.7);
    sg.addColorStop(0, "rgba(2,5,12,0.45)");
    sg.addColorStop(1, "rgba(2,5,12,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(x - wd * 0.3, y, wd * 0.6, hgt * 0.7);
  }

  /** 좌하단 전경: 해송이 선 절벽 (넓은 화면에서만). */
  private cliff(rim: number) {
    const { ctx, w, h } = this;
    if (w < 760) return;
    const dark = "#02050b";
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.8);
    ctx.bezierCurveTo(w * 0.03, h * 0.78, w * 0.06, h * 0.73, w * 0.1, h * 0.74);
    ctx.bezierCurveTo(w * 0.15, h * 0.75, w * 0.18, h * 0.83, w * 0.24, h * 0.87);
    ctx.bezierCurveTo(w * 0.28, h * 0.9, w * 0.3, h * 0.96, w * 0.33, h);
    ctx.closePath();
    ctx.fill();
    if (rim > 0.02) {
      ctx.strokeStyle = `rgba(255,160,90,${0.5 * rim})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.1, h * 0.74);
      ctx.bezierCurveTo(w * 0.15, h * 0.75, w * 0.18, h * 0.83, w * 0.24, h * 0.87);
      ctx.bezierCurveTo(w * 0.28, h * 0.9, w * 0.3, h * 0.96, w * 0.33, h);
      ctx.stroke();
    }
    // 해송: 휘어진 줄기와 층층이 퍼진 가지
    const px = w * 0.085;
    const py = h * 0.745;
    const th = h * 0.2;
    const sway = Math.sin(this.t * 0.6) * 1.2;
    ctx.strokeStyle = dark;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(4, w * 0.005);
    ctx.beginPath();
    ctx.moveTo(px, py + 6);
    ctx.bezierCurveTo(px - w * 0.012, py - th * 0.35, px + w * 0.024, py - th * 0.6, px + w * 0.012 + sway, py - th);
    ctx.stroke();
    ctx.lineWidth = Math.max(2, w * 0.0024);
    ctx.beginPath();
    ctx.moveTo(px - w * 0.004, py - th * 0.45);
    ctx.quadraticCurveTo(px - w * 0.04, py - th * 0.5, px - w * 0.07, py - th * 0.38);
    ctx.stroke();
    const clump = (cx: number, cy: number, rx: number, ry: number) => {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, -0.08, 0, 7);
      ctx.ellipse(cx - rx * 0.55, cy + ry * 0.35, rx * 0.55, ry * 0.7, 0.2, 0, 7);
      ctx.ellipse(cx + rx * 0.6, cy + ry * 0.3, rx * 0.5, ry * 0.65, -0.2, 0, 7);
      ctx.fill();
    };
    const tx = px + w * 0.012 + sway;
    const ty = py - th;
    clump(tx, ty, w * 0.045, h * 0.02);
    clump(tx - w * 0.035, ty + h * 0.05, w * 0.04, h * 0.017);
    clump(tx + w * 0.032, ty + h * 0.035, w * 0.034, h * 0.015);
    clump(px - w * 0.07, py - th * 0.36, w * 0.03, h * 0.013);
  }

  /** 소망/편지가 표면에 붙어 천천히 도는 태양 모형. */
  private globe(cx: number, cy: number, r: number, m: number) {
    const { ctx } = this;
    // 입체감
    const sh = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r * 1.02);
    sh.addColorStop(0, `rgba(255,250,225,${0.4 * m})`);
    sh.addColorStop(0.65, "rgba(255,170,60,0)");
    sh.addColorStop(1, `rgba(190,60,10,${0.55 * m})`);
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    ctx.clip();
    const pt = (lat: number, lon: number) => {
      const cl = Math.cos(lat);
      return { x: cl * Math.sin(lon), y: Math.sin(lat), z: cl * Math.cos(lon) };
    };
    // 흑점(표면 질감)
    for (let i = 0; i < 9; i++) {
      const p = pt(((i * 0.83) % 1.6) - 0.8, i * 2.1 + this.spin);
      if (p.z <= 0.05) continue;
      ctx.fillStyle = `rgba(150,60,0,${0.1 * p.z * m})`;
      ctx.beginPath();
      ctx.ellipse(cx + p.x * r, cy - p.y * r, r * 0.09 * p.z, r * 0.07, 0, 0, 7);
      ctx.fill();
    }
    // 소망: 황금각으로 흩어 붙인다. 소망이 적으면 빈 자리는 별빛으로 채운다.
    const slots = Math.max(18, this.wishList.length);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < slots; i++) {
      const lat = Math.asin(1 - (2 * (i + 0.5)) / slots) * 0.82;
      const p = pt(lat, i * 2.399963 + this.spin);
      if (p.z <= 0.08) continue;
      const px = cx + p.x * r * 0.97;
      const py = cy - p.y * r * 0.97;
      const wish = this.wishList[i];
      const a = clamp((p.z - 0.08) / 0.5) * m;
      if (wish) {
        let tx = wish.text;
        if (tx.length > 16) tx = tx.slice(0, 15) + "…";
        const fs = Math.max(9, r * 0.088 * (0.65 + 0.45 * p.z));
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(0.4 + 0.6 * p.z, 1);
        ctx.rotate(-p.x * 0.35);
        ctx.font = `${wish.mine ? 700 : 500} ${fs}px "Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif`;
        ctx.shadowColor = `rgba(255,240,190,${0.9 * a})`;
        ctx.shadowBlur = 6;
        ctx.fillStyle = wish.mine ? `rgba(70,22,0,${a})` : `rgba(110,45,0,${a * 0.9})`;
        ctx.fillText((wish.priv ? "✉ " : "") + tx, 0, 0);
        if (wish.mine) {
          ctx.fillStyle = this.skin === "gold" ? "#ffd477" : this.skin === "blue" ? "#9edcff" : this.skin === "flower" ? "#ffc1dc" : "#fffce8";
          ctx.fillText(this.skin === "flower" ? "✿" : this.skin === "gold" ? "✧" : "✦", 0, -fs * 1.4);
        }
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(255,252,235,${0.75 * a})`;
        ctx.font = `${Math.max(8, r * 0.07 * p.z)}px system-ui,sans-serif`;
        ctx.fillText("✦", px, py);
      }
    }
    ctx.restore();
  }

  private cloud(x: number, y: number, s: number, top: RGB, lit: RGB, a: number) {
    const { ctx } = this;
    const g = ctx.createLinearGradient(0, y - s * 0.3, 0, y + s * 0.22);
    g.addColorStop(0, css(top, a));
    g.addColorStop(1, css(lit, a));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * 0.2, 0, 0, 7);
    ctx.ellipse(x - s * 0.52, y + s * 0.05, s * 0.6, s * 0.16, 0, 0, 7);
    ctx.ellipse(x + s * 0.56, y + s * 0.04, s * 0.55, s * 0.15, 0, 0, 7);
    ctx.ellipse(x - s * 0.15, y - s * 0.1, s * 0.42, s * 0.17, 0, 0, 7);
    ctx.ellipse(x + s * 0.28, y - s * 0.07, s * 0.34, s * 0.14, 0, 0, 7);
    ctx.fill();
  }

  private rays(x: number, y: number, r: number, a: number) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.t * 0.05);
    ctx.fillStyle = `rgba(255,220,150,${0.08 * a})`;
    for (let i = 0; i < 14; i++) {
      ctx.rotate((Math.PI * 2) / 14);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r * 9, -r * 0.35);
      ctx.lineTo(r * 9, r * 0.35);
      ctx.fill();
    }
    ctx.restore();
  }

  private boat(x: number, y: number, s: number) {
    const { ctx } = this;
    ctx.fillStyle = "#050a14";
    ctx.beginPath();
    ctx.moveTo(x - 14 * s, y);
    ctx.lineTo(x + 14 * s, y);
    ctx.lineTo(x + 9 * s, y + 5 * s);
    ctx.lineTo(x - 9 * s, y + 5 * s);
    ctx.fill();
    ctx.fillRect(x - 1, y - 9 * s, 1.6, 9 * s);
    const g = ctx.createRadialGradient(x, y - 2 * s, 0, x, y - 2 * s, 18 * s);
    g.addColorStop(0, "rgba(255,225,150,0.9)");
    g.addColorStop(1, "rgba(255,200,100,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - 20 * s, y - 20 * s, 40 * s, 40 * s);
  }

  private lighthouse(x: number, y: number, s: number, dir = 1, beams = 1) {
    const { ctx } = this;
    ctx.fillStyle = "#050a14";
    ctx.beginPath();
    ctx.moveTo(x - 36 * s, y + 4);
    ctx.lineTo(x - 18 * s, y - 8 * s);
    ctx.lineTo(x + 18 * s, y - 8 * s);
    ctx.lineTo(x + 40 * s, y + 4);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 8 * s, y - 8 * s);
    ctx.lineTo(x - 5 * s, y - 58 * s);
    ctx.lineTo(x + 5 * s, y - 58 * s);
    ctx.lineTo(x + 8 * s, y - 8 * s);
    ctx.fill();
    ctx.fillRect(x - 8 * s, y - 66 * s, 16 * s, 8 * s);
    const lx = x;
    const ly = y - 62 * s;
    for (let k = 0; k < beams; k++) {
      const ang = Math.sin(this.t * 0.7 + k * 1.6) * 0.5;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.scale(dir, 1);
      ctx.rotate(ang - k * 0.12);
      const len = this.w * (0.4 + 0.05 * k);
      const bg = ctx.createLinearGradient(0, 0, len, 0);
      bg.addColorStop(0, `rgba(255,240,180,${0.45 - k * 0.1})`);
      bg.addColorStop(1, "rgba(255,240,180,0)");
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, -30);
      ctx.lineTo(len, 30);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = "#ffe9a8";
    ctx.beginPath();
    ctx.arc(lx, ly, 3 * s, 0, 7);
    ctx.fill();
  }

  private gull(x: number, y: number, s: number, ph: number, v: number) {
    const { ctx } = this;
    const flap = Math.sin(ph) * 5 * s;
    ctx.strokeStyle = v < 0.5 ? "rgba(200,215,240,0.75)" : "rgba(30,20,40,0.7)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 10 * s, y - flap);
    ctx.quadraticCurveTo(x - 4 * s, y - 4 * s + flap * 0.3, x, y);
    ctx.quadraticCurveTo(x + 4 * s, y - 4 * s + flap * 0.3, x + 10 * s, y - flap);
    ctx.stroke();
  }
}

const easeInOut = (t: number) => t * t * (3 - 2 * t);
/** 도구 수 → 화면에 그릴 개수. 처음엔 하나씩 눈에 띄게 늘고, 많아질수록 완만하게 max 에 가까워진다. */
const vis = (n: number, max: number, tau: number) => (n <= 0 ? 0 : Math.max(1, Math.round(max * (1 - Math.exp(-n / tau)))));

function mulberry(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
