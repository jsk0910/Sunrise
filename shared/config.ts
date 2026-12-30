// 서버와 클라이언트가 공유하는 경제/밸런스 설정. 기획서 5장, sim/balance_sim.py 와 같은 값을 쓴다.

export const TARGET = 8_300_000_000; // 지구 인구수(근사)
export const MAX_MEMBERS = 50;
export const OFFLINE_CAP_MS = 12 * 3600 * 1000;
export const SOLO_DISCOUNT = 0.8;
export const PROD_SCALE = 0.6; // 0.4 → 0.55 → 0.65(난이도 완화) → 0.6(파티 보너스 상한을 올리며 재조정)
export const GROWTH = 1.15;
export const PARTY_BONUS_PER = 4.0; // 동시 접속 중인 다른 멤버 1명당
export const PARTY_BONUS_MAX = 10.0;
export const MAX_CPS = 12; // 서버가 인정하는 플레이어당 최대 초당 클릭(매크로 방지)
export const WISH_MAX_LEN = 100;
export const WISH_DAILY_LIMIT = 3;

export const BURSTS = [
  { id: "firework", name: "불씨 폭죽", cooldown: 600_000, blurb: "금고 1% 사용 · 5%의 빛 획득", icon: "spark" },
  { id: "ritual", name: "일출 기원제", cooldown: 3_600_000, blurb: "60초간 방 전원 클릭 ×5", icon: "sun" },
  { id: "solidarity", name: "연대의 불꽃", cooldown: 1_800_000, blurb: "금고 1% 사용 · 접속 인원당 2% 획득 (최대 5명)", icon: "users" },
] as const;
export type BurstId = typeof BURSTS[number]["id"];
export const STAR_SKINS = [
  { id: "basic", name: "기본 별", cost: 0, color: "#fffce8", glyph: "✦" },
  { id: "gold", name: "금빛 별", cost: 20, color: "#ffd477", glyph: "✧" },
  { id: "blue", name: "푸른 별", cost: 30, color: "#9edcff", glyph: "✦" },
  { id: "flower", name: "꽃별", cost: 50, color: "#ffc1dc", glyph: "✿" },
] as const;
export function burstCost(id: string, vault: number, clickLevel: number) {
  return Math.max(1, Math.ceil(id === "ritual"
    ? CLICK_UPGRADES[Math.min(clickLevel, CLICK_UPGRADES.length - 1)].cost * 0.1 : vault * 0.01));
}

export interface Generator {
  name: string;
  base: number;
  rate: number; // 초당 생산(배율 전)
  blurb: string;
}

export const GENERATORS: Generator[] = [
  { name: "갈매기", base: 15, rate: 0.1, blurb: "하늘을 난다" },
  { name: "어선", base: 100, rate: 1, blurb: "바다에 불빛이 켜진다" },
  { name: "등대", base: 1_100, rate: 8, blurb: "수평선을 비춘다" },
  { name: "파도 발전기", base: 12_000, rate: 47, blurb: "파도가 반짝인다" },
  { name: "해돋이 제단", base: 130_000, rate: 260, blurb: "하늘이 붉어진다" },
  { name: "새벽 구름", base: 1_400_000, rate: 1_400, blurb: "구름이 물든다" },
  { name: "수평선 문", base: 20_000_000, rate: 7_800, blurb: "수평선이 열린다" },
  { name: "태양의 씨앗", base: 330_000_000, rate: 44_000, blurb: "해 끝이 보인다" },
];

// 보유 수 마일스톤 배수(무료)
export const MILESTONES: Record<number, number> = { 10: 2, 25: 2, 50: 2, 100: 2 };

export interface ClickUpgrade {
  cost: number;
  kind: "add" | "mul";
  value: number;
  name: string;
}

export const CLICK_UPGRADES: ClickUpgrade[] = [
  { cost: 50, kind: "add", value: 2, name: "따뜻한 손" },
  { cost: 500, kind: "add", value: 8, name: "햇살 장갑" },
  { cost: 5_000, kind: "mul", value: 2, name: "불씨 부적" },
  { cost: 50_000, kind: "mul", value: 2, name: "새벽 기도" },
  { cost: 500_000, kind: "mul", value: 2, name: "수평선의 약속" },
  { cost: 5_000_000, kind: "mul", value: 2, name: "파도의 박자" },
  { cost: 50_000_000, kind: "mul", value: 2, name: "모두의 손길" },
  { cost: 500_000_000, kind: "mul", value: 2, name: "첫 빛의 맹세" },
];

export interface RoomEconomy {
  counts: number[];
  clickLevel: number;
  solo: boolean;
}

export function milestoneMult(n: number): number {
  let m = 1;
  for (const [k, v] of Object.entries(MILESTONES)) if (n >= Number(k)) m *= v;
  return m;
}

export function genCost(e: RoomEconomy, i: number): number {
  const d = e.solo ? SOLO_DISCOUNT : 1;
  return Math.ceil(GENERATORS[i].base * GROWTH ** e.counts[i] * d);
}

export function clickValue(e: RoomEconomy): number {
  let add = 1;
  let mul = 1;
  for (const u of CLICK_UPGRADES.slice(0, e.clickLevel)) {
    if (u.kind === "add") add += u.value;
    else mul *= u.value;
  }
  return add * mul;
}

export function autoRate(e: RoomEconomy): number {
  let r = 0;
  for (let i = 0; i < GENERATORS.length; i++) {
    r += GENERATORS[i].rate * e.counts[i] * milestoneMult(e.counts[i]);
  }
  return r * PROD_SCALE;
}

export function partyMult(online: number): number {
  return 1 + Math.min(PARTY_BONUS_MAX, PARTY_BONUS_PER * Math.max(0, online - 1));
}

/**
 * 장면 진행도 0~1. 빛은 지수적으로 늘어나므로 로그 스케일로 보여 준다.
 * 100% 는 실제로 TARGET 에 도달했을 때만 된다.
 */
export function sceneProgress(total: number): number {
  if (total >= TARGET) return 1;
  const v = Math.log10(1 + total) / Math.log10(1 + TARGET);
  return Math.min(0.999, Math.max(0, v));
}

export interface Milestone {
  at: number;
  title: string;
  reward: string;
}

export const SCENE_MILESTONES: Milestone[] = [
  { at: 0, title: "칠흑의 밤바다", reward: "칭호 「새벽 순례자」" },
  { at: 0.1, title: "수평선이 푸르러진다", reward: "클릭 이펙트 개방" },
  { at: 0.25, title: "어선 불빛과 갈매기", reward: "상점 확장" },
  { at: 0.5, title: "하늘이 보랏빛으로 번진다", reward: "소망 별 스킨" },
  { at: 0.75, title: "붉은 띠, 물드는 구름", reward: "방 외형 변경" },
  { at: 0.9, title: "해 끝이 보인다", reward: "마지막 한 걸음" },
  { at: 1, title: "해가 떠올랐다", reward: "「첫 빛 목격자」 배지" },
];
