// 첫 방문 랜딩 + 계정당 1회 튜토리얼
import "./onboard.css";

/** 처음 온 방문자에게만 보여 주는 소개 화면. "시작하기"를 누르면 resolve. */
export function showLanding(): Promise<void> {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "landing";
    el.innerHTML = `
      <div class="landing-in">
        <img class="landing-logo" src="/images/sunrise-2026-logo.png" alt="Sunrise 2026">
        <h1>한 해의 첫 빛,<br>일출을 함께</h1>
        <p class="lead">달이 지고 새벽이 오는 바다. 우리가 모은 빛으로 해를 띄워 올려요.<br>목표는 지구의 인구 수만큼, <b>83억</b>의 빛이에요.</p>
        <ul class="landing-points">
          <li><b>누르면 모여요</b><span>화면을 누르거나 도구를 사서 빛을 모아요.</span></li>
          <li><b>함께하면 빨라져요</b><span>방을 만들어 가족·친구를 초대하면 파티 보너스를 받아요. 혼자서도 할 수 있어요.</span></li>
          <li><b>소망을 걸어요</b><span>새해 소망을 써서 해에 붙여요. 공개 범위는 직접 정해요.</span></li>
        </ul>
        <button class="btn pri landing-go" id="landingGo">시작하기</button>
        <p class="landing-note">가입 없이 바로 시작해요. 이미 계정이 있다면 시작 후 오른쪽 위 계정 버튼에서 로그인하세요.</p>
        <p class="landing-links"><a href="/privacy.html" target="_blank" rel="noopener">개인정보처리방침</a> · <a href="/terms.html" target="_blank" rel="noopener">이용약관</a> · <a href="/guide.html" target="_blank" rel="noopener">게임 안내</a></p>
      </div>`;
    document.body.appendChild(el);
    const go = el.querySelector<HTMLButtonElement>("#landingGo")!;
    go.focus();
    go.addEventListener("click", () => {
      localStorage.setItem("sunrise.landing", "1");
      el.classList.add("out");
      setTimeout(() => el.remove(), 350);
      resolve();
    });
  });
}

const STEPS: { sel: string; title: string; body: string }[] = [
  { sel: "", title: "화면을 눌러 빛을 모아요", body: "어디든 누르면 빛이 쌓여요. 빠르게 눌러도 괜찮아요. 해가 뜨는 정도는 위쪽 막대에서 볼 수 있어요." },
  { sel: ".vault", title: "모은 빛은 여기에", body: "보유한 빛이에요. 이 빛으로 도구를 사면 더 빨리, 더 많이 모여요." },
  { sel: "#panel", title: "도구를 사요", body: "자동으로 빛을 만드는 도구와 클릭 한 번의 힘을 키우는 도구가 있어요. 방 멤버가 함께 쓰는 빛이에요." },
  { sel: "#wishBtn", title: "소망을 걸어요", body: "새해 소망을 쓰면 해에 걸려요. 방 멤버에게만 보이게 하거나 나만 보게 할 수 있어요." },
  { sel: "#inviteBtn", title: "함께하면 훨씬 빨라요", body: "초대 링크로 친구를 부르면 파티 보너스가 붙어요. 방은 최대 50명까지 함께해요." },
  { sel: "#accountBtn", title: "기록을 지켜요", body: "소셜 계정을 연결하면 다른 기기에서도 이어서 할 수 있어요. 준비 끝, 즐거운 일출 되세요!" },
];

/** 계정당 1회 튜토리얼. 끝나거나 건너뛰면 onDone 호출. */
export function runTutorial(onDone: () => void) {
  let i = 0;
  const card = document.createElement("div");
  card.className = "glass tut";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "게임 안내");
  document.body.appendChild(card);
  let hl: Element | null = null;

  const finish = () => {
    hl?.classList.remove("tut-hl");
    card.remove();
    onDone();
  };
  const show = () => {
    hl?.classList.remove("tut-hl");
    const s = STEPS[i];
    hl = s.sel ? document.querySelector(s.sel) : null;
    hl?.classList.add("tut-hl");
    const last = i === STEPS.length - 1;
    card.innerHTML = `
      <div class="tut-step num">${i + 1} / ${STEPS.length}</div>
      <b>${s.title}</b>
      <p>${s.body}</p>
      <div class="tut-acts">
        <button class="btn sm" data-t="skip">${last ? "닫기" : "건너뛰기"}</button>
        <button class="btn sm pri" data-t="next">${last ? "시작!" : "다음"}</button>
      </div>`;
    card.querySelector<HTMLElement>("[data-t=next]")!.focus();
  };
  card.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
    if (t === "skip") finish();
    else if (t === "next") { if (i >= STEPS.length - 1) finish(); else { i++; show(); } }
  });
  show();
}
