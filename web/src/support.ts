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

/** 엔딩 카드용 한 줄. */
export function supportLine(): string {
  if (!links.length) return "";
  return `<p class="supportline">${esc(message || "이 게임이 마음에 들었다면")} ${anchors()}</p>`;
}
