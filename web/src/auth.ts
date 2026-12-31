// 계정/소셜 로그인 UI. main.ts 와는 AuthCtx 로만 연결한다.
import "./auth.css";
import { supportSection } from "./support";

export interface AuthCtx {
  api: <T = any>(path: string, body?: unknown, method?: string) => Promise<T>;
  modal: (html: string, mount?: (el: HTMLElement, close: () => void) => void) => () => void;
  toast: (msg: string, cls?: string, ic?: string) => void;
  icon: (name: string, size?: number, cls?: string) => string;
  esc: (s: unknown) => string;
  /** 닉네임 변경 등 서버 상태가 바뀐 뒤 현재 방 화면을 다시 불러온다. */
  refreshRoom: () => void;
}

interface AuthMe {
  nickname: string;
  guest: boolean;
  identities: { provider: string; label: string }[];
  providers: { id: string; label: string; pending?: boolean }[];
}

/** 로그인 후 돌아왔을 때(/?auth=코드 또는 /?authError=메시지) 처리한다. */
export async function handleAuthReturn(api: AuthCtx["api"]): Promise<{ token?: string; notice?: string; error?: string }> {
  const url = new URL(location.href);
  const code = url.searchParams.get("auth");
  const err = url.searchParams.get("authError");
  if (!code && !err) return {};
  url.searchParams.delete("auth");
  url.searchParams.delete("authError");
  history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
  if (err) return { error: err };
  try {
    const r = await api<{ token: string; notice: string }>("/api/auth/exchange", { code });
    return { token: r.token, notice: r.notice };
  } catch (e: any) {
    return { error: e.message };
  }
}

const STORAGE_KEYS = ["sunrise.token", "sunrise.room"];
function resetLocal() {
  for (const k of STORAGE_KEYS) localStorage.removeItem(k);
  location.replace("/");
}

export function initAuth(ctx: AuthCtx) {
  const { api, modal, toast, icon, esc } = ctx;
  let guest = true;
  let nudged = localStorage.getItem("sunrise.nudged") === "1";

  const btn = document.createElement("button");
  btn.className = "glass act acct";
  btn.id = "accountBtn";
  btn.setAttribute("aria-label", "계정");
  btn.innerHTML = `${icon("user", 20)}<span>계정</span>`;
  document.querySelector(".top")?.appendChild(btn);
  btn.addEventListener("click", () => void openAccount());

  async function refresh() {
    try {
      const me = await api<AuthMe>("/api/auth/me");
      guest = me.guest;
      btn.classList.toggle("guest", guest);
      btn.title = guest ? "비회원 — 소셜 계정을 연결하면 기록을 지킬 수 있어요" : "계정";
      if (guest && !nudged) {
        // 한 번만, 어느 정도 플레이한 뒤에 부드럽게 안내한다.
        setTimeout(() => {
          if (!guest || nudged) return;
          nudged = true;
          localStorage.setItem("sunrise.nudged", "1");
          toast("<b>기록을 지키세요</b><small>우측 상단 계정에서 소셜 계정을 연결하면 기기를 바꿔도 이어서 할 수 있어요.</small>", "ms", "user");
        }, 120_000);
      }
    } catch {
      /* 세션 준비 전이면 무시 */
    }
  }

  async function openAccount() {
    let me: AuthMe;
    try {
      me = await api<AuthMe>("/api/auth/me");
    } catch (e: any) {
      return toast(esc(e.message));
    }
    const linked = new Set(me.identities.map((i) => i.provider));
    const sso = me.providers.length
      ? me.providers
          .map((p) => {
            const on = linked.has(p.id);
            return `<button class="sso ${esc(p.id)}" data-sso="${esc(p.id)}" ${on ? "disabled" : ""}>${on ? icon("check", 18) + esc(p.label) + " 연결됨" : esc(p.label) + (me.guest ? "로 계속하기" : " 연결하기")}</button>`;
          })
          .join("")
      : `<p class="note" style="padding-left:0">아직 로그인 제공자가 설정되지 않았어요. (서버 설정: docs/로그인설정.md)</p>`;

    const pendingNote = me.guest && me.providers.some((p) => p.pending)
      ? `<p class="note pending-note" style="padding-left:0;margin-top:10px">${esc(me.providers.filter((p) => p.pending).map((p) => p.label).join("·"))} 로그인은 심사 중이라 일부 계정은 로그인되지 않을 수 있어요. 그럴 땐 아래 <b>이어하기 코드</b>를 이용해 주세요.</p>`
      : "";
    modal(
      `<h2>계정</h2>
       <div class="acctcard ${me.guest ? "guest" : "linked"}">
         <span class="tile">${icon(me.guest ? "user" : "check", 22)}</span>
         <div><b>${me.guest ? "비회원으로 플레이 중" : "소셜 계정으로 연결됨"}</b>
         <span>${me.guest ? "기록이 이 브라우저에만 저장돼요. 소셜 계정을 연결하면 기기를 바꾸거나 브라우저 데이터를 지워도 이어서 할 수 있어요." : esc(me.identities.map((i) => i.label).join(" · "))}</span></div>
       </div>
       <h3>${me.guest ? "소셜 계정으로 기록 지키기" : "소셜 계정"}</h3>
       <div class="ssolist">${sso}</div>
       ${pendingNote}
       ${me.guest ? `<p class="note" style="padding-left:0;margin-top:10px">이미 연결해 둔 계정이 있다면 그 계정으로 로그인해 보세요. 이 브라우저의 기록은 그 계정에 합쳐져요. 우리는 계정 식별자만 저장하고 이메일이나 실명은 받지 않아요.</p>` : ""}
       ${me.guest ? `<h3>이어하기 코드</h3>
       <p class="note" style="padding-left:0">소셜 로그인 없이도 다른 기기·브라우저에서 이어서 하려면 이 코드를 복사해 두세요. <b>코드를 아는 사람은 이 계정으로 들어올 수 있으니 다른 사람에게 공유하지 마세요.</b></p>
       <div class="field"><input type="password" id="rcode" readonly value="${esc(localStorage.getItem("sunrise.token") ?? "")}" aria-label="이어하기 코드"><button class="btn" id="rshow" style="flex:none">보기</button><button class="btn" id="rcopy" style="flex:none">복사</button></div>
       <div class="field"><input type="text" id="rin" placeholder="다른 기기의 코드를 붙여넣기" aria-label="가져올 이어하기 코드" autocomplete="off"><button class="btn" id="rgo" style="flex:none">이어하기</button></div>
       <p class="note" style="padding-left:0">이어하기를 하면 이 브라우저의 현재 기록은 코드의 계정으로 바뀌어요.</p>` : ""}
       <h3>닉네임</h3>
       <div class="field"><input type="text" id="nick" maxlength="16" value="${esc(me.nickname)}" aria-label="닉네임"><button class="btn" id="nickSave" style="flex:none">저장</button></div>
       ${me.guest ? "" : `<h3>세션</h3>
       <div class="field"><button class="btn" id="lo" style="flex:1">로그아웃</button><button class="btn" id="loAll" style="flex:1">모든 기기에서 로그아웃</button></div>`}
       ${supportSection()}
       <p class="note legal-links"><a href="/privacy.html" target="_blank" rel="noopener">개인정보처리방침</a> · <a href="/terms.html" target="_blank" rel="noopener">이용약관</a> · <a href="/guide.html" target="_blank" rel="noopener">게임 안내</a></p>
      <h3>계정 삭제</h3>
       <p class="note" style="padding-left:0">내 소망, 볕, 꾸미기 기록이 지워져요. 다른 멤버가 있는 방은 가장 먼저 들어온 멤버에게 방장이 넘어가요. 되돌릴 수 없어요.</p>
       <div class="field"><input type="text" id="delc" placeholder="확인하려면 &quot;삭제&quot; 입력" aria-label="삭제 확인 문구"><button class="btn danger" id="del" style="flex:none" disabled>삭제</button></div>
       <div class="err" id="aerr" role="alert"></div>`,
      (el) => {
        const err = (m: string) => ((el.querySelector("#aerr") as HTMLElement).textContent = m);
        el.addEventListener("click", async (ev) => {
          const b = (ev.target as HTMLElement).closest("button") as HTMLButtonElement | null;
          if (!b) return;
          try {
            if (b.dataset.sso) {
              b.disabled = true;
              b.textContent = "이동 중…";
              const r = await api<{ url: string }>(`/api/auth/${b.dataset.sso}/start`, {});
              location.href = r.url;
            } else if (b.id === "nickSave") {
              const v = (el.querySelector("#nick") as HTMLInputElement).value.trim();
              if (!v) return err("닉네임을 입력해 주세요.");
              await api("/api/nickname", { nickname: v });
              toast("닉네임을 바꿨어요.", "", "check");
              ctx.refreshRoom();
            } else if (b.id === "rshow") {
              const i = el.querySelector("#rcode") as HTMLInputElement;
              i.type = i.type === "password" ? "text" : "password";
              b.textContent = i.type === "password" ? "보기" : "숨기기";
            } else if (b.id === "rcopy") {
              await navigator.clipboard.writeText((el.querySelector("#rcode") as HTMLInputElement).value);
              toast("이어하기 코드를 복사했어요. 안전한 곳에 보관하세요.", "", "check");
            } else if (b.id === "rgo") {
              const code = (el.querySelector("#rin") as HTMLInputElement).value.trim();
              if (!/^[A-Za-z0-9_-]{16,128}$/.test(code)) return err("코드 형식이 맞지 않아요.");
              if (code === localStorage.getItem("sunrise.token")) return err("지금 사용 중인 계정이에요.");
              const r = await fetch("/api/me", { headers: { "x-token": code } });
              if (!r.ok) return err("이 코드의 계정을 찾을 수 없어요.");
              localStorage.setItem("sunrise.token", code);
              localStorage.removeItem("sunrise.room");
              location.reload();
            } else if (b.id === "lo") {
              resetLocal();
            } else if (b.id === "loAll") {
              await api("/api/auth/logout-all", {});
              resetLocal();
            } else if (b.id === "del") {
              await api("/api/auth/delete", { confirm: "삭제" });
              resetLocal();
            }
          } catch (e: any) {
            err(e.message);
            if (b.dataset.sso) {
              b.disabled = false;
              b.textContent = "다시 시도";
            }
          }
        });
        const dc = el.querySelector("#delc") as HTMLInputElement;
        dc.addEventListener("input", () => ((el.querySelector("#del") as HTMLButtonElement).disabled = dc.value.trim() !== "삭제"));
      },
    );
  }

  return { refresh };
}
