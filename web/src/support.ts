// 후원 링크. 서버(/api/config)가 내려 주는 https 링크만 보여 준다. 설정이 없으면 아무것도 그리지 않는다.
import "./support.css";

interface DonateLink {
  label: string;
  url: string;
}
let links: DonateLink[] = [];
let message = "";

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const supportReady: Promise<void> = fetch("/api/config")
  .then((r) => (r.ok ? r.json() : null))
  .then((c) => {
    if (!c) return;
    links = Array.isArray(c.donate) ? c.donate.filter((l: DonateLink) => typeof l?.url === "string" && l.url.startsWith("https://")) : [];
    message = typeof c.donateMessage === "string" ? c.donateMessage : "";
  })
  .catch(() => {});

const anchors = () =>
  links.map((l) => `<a class="donate" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join("");

/** 계정 모달용 섹션. */
export function supportSection(): string {
  if (!links.length) return "";
  return `<h3>후원하기</h3>
    <p class="note">${esc(message || "이 게임이 마음에 든다면 응원해 주세요. 후원은 선택이고, 게임 진행에는 영향이 없어요.")}</p>
    <div class="donatelist">${anchors()}</div>`;
}

/** 소망/초대 창용 컴팩트 한 줄: 작은 버튼만, 문구는 짧게. */
export function supportCompact(): string {
  if (!links.length) return "";
  return `<div class="supportcompact"><span>마음에 들었다면</span>${anchors()}</div>`;
}

/** 엔딩 카드용 한 줄. */
export function supportLine(): string {
  if (!links.length) return "";
  return `<p class="supportline">${esc(message || "이 게임이 마음에 들었다면")} ${anchors()}</p>`;
}

// ---------- 광고(AdSense) ----------
// 계정 창·방 목록·완료 카드 같은 "게임 밖" 화면에만 쓴다. 플레이 화면에는 절대 넣지 않는다.
let adCfg: { client: string; slot: string } | null = null;
void supportReady.then(() =>
  fetch("/api/config").then((r) => r.json()).then((c) => {
    if (c?.adsense && /^ca-pub-\d+$/.test(c.adsense.client) && /^\d+$/.test(c.adsense.slot)) adCfg = c.adsense;
  }).catch(() => {}),
);
let adScript = false;

/** 광고 자리 표시(설정이 없으면 빈 문자열). 삽입 후 fillAds(root) 를 부른다. */
export function adSlot(): string {
  return adCfg ? `<div class="adbox" data-ad="1" aria-label="광고"><small>광고</small></div>` : "";
}

export function fillAds(root: ParentNode) {
  if (!adCfg) return;
  const boxes = root.querySelectorAll<HTMLElement>(".adbox[data-ad='1']");
  if (!boxes.length) return;
  if (!adScript) {
    adScript = true;
    const s = document.createElement("script");
    s.async = true;
    s.crossOrigin = "anonymous";
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adCfg.client)}`;
    document.head.appendChild(s);
  }
  boxes.forEach((b) => {
    b.dataset.ad = "done";
    const ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.dataset.adClient = adCfg!.client;
    ins.dataset.adSlot = adCfg!.slot;
    ins.dataset.adFormat = "auto";
    ins.dataset.fullWidthResponsive = "true";
    b.appendChild(ins);
    try {
      ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
    } catch {
      /* 광고 차단기 등 — 조용히 무시 */
    }
  });
}
