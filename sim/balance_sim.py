"""일출 방 경제 밸런스 시뮬레이터.

방 1개(독립 게임)가 목표 TARGET 에 도달하는 시간을 몬테카를로로 측정한다.
실행: python balance_sim.py
"""
import random
import statistics as st
import os
import sys

TARGET = 8_300_000_000          # 지구 인구수(근사)
STEP = 60                       # 시뮬레이션 단위(초) = 1분
MAX_DAYS = 30
OFFLINE_CAP_H = float(os.environ.get("CAP_H", 12))              # 마지막 접속 후 자동 생산이 이어지는 최대 시간
SOLO_DISCOUNT = 0.8             # 솔로 방 도구 비용 배율
PARTY_BONUS_PER = float(os.environ.get("PB", 6.0))          # 동시 접속 1명당 보너스
PARTY_BONUS_MAX = float(os.environ.get("PBMAX", 12.0))
CLICK_CPS = 1.4                 # 접속 중 평균 유효 클릭/초 (연타 아님, 캐주얼)
PROD_SCALE = float(os.environ.get("PROD", 1.0))   # 전체 생산 배율(밸런스 레버)
CLICK_SCALE = float(os.environ.get("CLICKS", 1.0))   # 클릭 수익 배율
GROWTH = float(os.environ.get("GROWTH", 1.12))                   # 도구 가격 증가율
SPEND = os.environ.get("SPEND", "1") == "1"   # 1: 쓰면 목표도 줄어든다(보유 빛 = 진행도)

# (이름, 기본비용, 초당 생산)
GENERATORS = [
    ("갈매기",        15,           0.1),
    ("어선",          100,          1),
    ("등대",          1_100,        8),
    ("파도 발전기",   12_000,       47),
    ("해돋이 제단",   130_000,      260),
    ("새벽 구름",     1_400_000,    1_400),
    ("수평선 문",     20_000_000,   7_800),
    ("태양의 씨앗",   330_000_000,  44_000),
]
# 도구 보유 수 마일스톤 배수 (무료)
MILESTONES = {10: 2, 25: 2, 50: 2, 100: 2}

# 클릭 업그레이드: (비용, 종류, 값)  add=클릭 기본값 가산, mul=배수
CLICK_UPGRADES = [
    (50,            "add", 2,  0),
    (500,           "add", 8,  0),
    (5_000,         "mul", 3,  0.04),
    (50_000,        "mul", 3,  0.06),
    (500_000,       "mul", 2,  0.08),
    (5_000_000,     "mul", 2,  0.1),
    (50_000_000,    "mul", 2,  0.12),
    (500_000_000,   "mul", 2,  0.15),
]

# 플레이어 유형: 하루 접속 분
PERSONAS = {"casual": 15, "normal": 30, "heavy": 60}


def milestone_mult(n):
    m = 1
    for k, v in MILESTONES.items():
        if n >= k:
            m *= v
    return m


def make_sessions(minutes_per_day, rng, synced=False, together=False):
    """하루 단위 세션 [(시작분, 길이분)] 를 만든다. 하루 패턴을 날마다 새로 뽑는다."""
    def day():
        n = rng.choice([1, 2, 3]) if minutes_per_day >= 20 else rng.choice([1, 2])
        total = minutes_per_day * rng.uniform(0.7, 1.3)
        if rng.random() < 0.1:       # 10% 확률로 그날은 접속 안 함
            return []
        cuts = sorted(rng.random() for _ in range(n))
        lens = [max(3, total / n) for _ in range(n)]
        out = []
        for ln in lens:
            if synced:
                start = rng.gauss(21 * 60, 45)          # 저녁에 몰림
            else:
                start = rng.choice([
                    rng.gauss(8 * 60, 60), rng.gauss(12.5 * 60, 50),
                    rng.gauss(19 * 60, 90), rng.gauss(22.5 * 60, 60)])
            start = int(min(max(start, 0), 24 * 60 - 1))
            out.append((start, int(ln)))
        return out
    days = [day() for _ in range(MAX_DAYS)]
    if together:
        days[0] = [(0, 12 * 60)]       # 첫날 12시간 전원 접속(마라톤 플레이)
    return days


class Room:
    def __init__(self, n_players, rng, mix, synced, together=False):
        self.n = n_players
        self.solo = n_players == 1
        self.counts = [0] * len(GENERATORS)
        self.click_level = 0
        self.vault = 0.0
        self.total = 0.0
        self.offline_s = 0
        # 플레이어별 하루 세션표
        self.sched = []
        for _ in range(n_players):
            persona = rng.choices(["casual", "normal", "heavy"], weights=mix)[0]
            self.sched.append(make_sessions(PERSONAS[persona], rng, synced, together))
        self.avg_active = sum(
            PERSONAS[p] for p in ["normal"]) / 1440  # 기대 접속 비율(대략)

    # --- 경제 계산 ---
    def cost(self, i):
        d = SOLO_DISCOUNT if self.solo else 1.0
        return GENERATORS[i][1] * (GROWTH ** self.counts[i]) * d

    def click_value_at(self, level, online=1):
        add, mul, pct = 1, 1, 0.0
        for c, kind, v, rp in CLICK_UPGRADES[:level]:
            if kind == "add":
                add += v
            else:
                mul *= v
            pct += rp
        return (add * mul + self.auto_rate() * pct / max(1, online)) * CLICK_SCALE

    def click_pct(self):
        return sum(u[3] for u in CLICK_UPGRADES[: self.click_level])

    def click_value(self, online=1):
        return self.click_value_at(self.click_level, online)

    def auto_rate(self):
        return PROD_SCALE * sum(GENERATORS[i][2] * self.counts[i] * milestone_mult(self.counts[i])
                   for i in range(len(GENERATORS)))

    def party_mult(self, online):
        return 1 + min(PARTY_BONUS_MAX, PARTY_BONUS_PER * max(0, online - 1))

    def best_purchase(self, exp_click_cps):
        """투자 회수 시간이 가장 짧은 항목 반환 (kind, idx, cost)."""
        best, best_pb = None, float("inf")
        base_rate = self.auto_rate() + exp_click_cps * self.click_value()
        for i, (_, _, p) in enumerate(GENERATORS):
            n = self.counts[i]
            gain = p * (n + 1) * milestone_mult(n + 1) - p * n * milestone_mult(n)
            pb = self.cost(i) / (gain * (1 + exp_click_cps * self.click_pct()))
            if pb < best_pb:
                best, best_pb = ("gen", i, self.cost(i), pb), pb
        if self.click_level < len(CLICK_UPGRADES):
            c = CLICK_UPGRADES[self.click_level][0]
            gain = exp_click_cps * (self.click_value_at(self.click_level + 1) - self.click_value())
            if gain > 0:
                pb = c / gain
                if pb < best_pb:
                    best, best_pb = ("click", self.click_level, c, pb), pb
        return best


def run(n_players, rng, mix=(0.5, 0.35, 0.15), synced=False, together=False):
    room = Room(n_players, rng, mix, synced, together)
    # 투자 판단용 기대 클릭 속도: 방 전체 평균 접속 분 기반
    mean_min = sum(PERSONAS[p] * w for p, w in zip(PERSONAS, mix))
    exp_click_cps = n_players * (mean_min / 1440) * CLICK_CPS
    steps = MAX_DAYS * 24 * 3600 // STEP
    for t in range(steps):
        sec = t * STEP
        day, minute = divmod(t, 1440)
        online = 0
        for s in room.sched:
            for st_, ln in s[day]:
                if st_ <= minute < st_ + ln:
                    online += 1
                    break
        pm = room.party_mult(online) if online else 1.0
        if online:
            room.offline_s = 0
        else:
            room.offline_s += STEP
        gained = 0.0
        if room.offline_s <= OFFLINE_CAP_H * 3600:
            gained += room.auto_rate() * STEP * pm
        if online:
            gained += online * CLICK_CPS * STEP * room.click_value(online) * pm
        room.vault += gained
        room.total += gained
        if (room.vault if SPEND else room.total) >= TARGET:
            return sec / 3600
        if online:
            for _ in range(50):   # 한 틱 최대 구매 횟수
                b = room.best_purchase(exp_click_cps)
                if not b or b[2] > room.vault:
                    break
                kind, idx, cost, pb = b
                if SPEND:
                    # 쓴 만큼 목표가 줄어든다: 회수 시간이 남은 시간보다 길면 사지 않는다.
                    rate_now = room.auto_rate() * pm + online * CLICK_CPS * room.click_value(online) * pm
                    if pb * 1.5 > (TARGET - room.vault) / max(rate_now, 1e-9):
                        break
                room.vault -= cost
                if kind == "gen":
                    room.counts[idx] += 1
                else:
                    room.click_level += 1
    return None


def summarize(label, n, runs, **kw):
    res, fail = [], 0
    for seed in range(runs):
        r = run(n, random.Random(seed * 7919 + n), **kw)
        if r is None:
            fail += 1
        else:
            res.append(r)
    if not res:
        print(f"{label:<28} 완주 실패({fail}/{runs})")
        return
    res.sort()
    q = lambda p: res[min(len(res) - 1, int(len(res) * p))]
    f = lambda h: f"{h/24:5.1f}일" if h >= 48 else f"{h:5.1f}시간"
    extra = f"  미완주 {fail}" if fail else ""
    print(f"{label:<28} 중앙값 {f(q(0.5))} | 빠른10% {f(q(0.1))} | 느린10% {f(q(0.9))}{extra}")


if __name__ == "__main__":
    runs = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    print(f"목표 {TARGET:,} / 방당 최대 50명 / 시행 {runs}회\n")
    print("[솔로]")
    summarize("솔로 캐주얼(15분/일)", 1, runs, mix=(1, 0, 0))
    summarize("솔로 보통(30분/일)", 1, runs, mix=(0, 1, 0))
    summarize("솔로 헤비(60분/일)", 1, runs, mix=(0, 0, 1))
    print("\n[소규모 파티 3~6명, 혼합 유형]  흩어진 접속 / 저녁 동시 접속")
    for n in (3, 4, 5, 6):
        summarize(f"{n}명 흩어짐", n, runs)
        summarize(f"{n}명 저녁 동시", n, runs, synced=True)
    print("\n[다같이 접속(첫 12시간 전원 온라인)]")
    for n in (2, 3, 4, 6, 10, 20, 50):
        summarize(f"{n}명 다같이", n, runs, together=True)
    print("\n[중대형]")
    for n in (10, 20, 50):
        summarize(f"{n}명 흩어짐", n, runs)
        summarize(f"{n}명 저녁 동시", n, runs, synced=True)
