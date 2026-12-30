# 한 해의 첫 빛 — 동해 일출

방마다 독립된 동해 바다에서, 구성원이 빛을 모아 해를 띄우는 협동 클리커 게임.
기획은 `docs/기획서.md`, 밸런스 시뮬레이터는 `sim/` 참고.

## 실행
```bash
npm install
npm run build      # web/dist 생성
npm start          # http://localhost:3417  (PORT 환경변수로 변경)
```
개발 모드(핫 리로드): 터미널 두 개에서 `npm run dev:server`, `npm run dev:web` → http://localhost:5417

- 데이터는 `data/sunrise.db`(SQLite, Node 내장 `node:sqlite`)에 저장된다. `DB_PATH` 로 위치 변경.
- Node 22.5+ 필요 (개발은 Node 24).

## 로그인
비회원으로 바로 시작하고, 계정 버튼에서 Google/카카오/네이버를 연결해 기록을 지킨다. 설정은 `docs/로그인설정.md`, 환경변수는 `.env.example`.

## 배포
Railway 에 올리는 방법은 `docs/배포.md`. (`Dockerfile`, `railway.json`, `/healthz`, 보안 헤더, 자동 백업 포함)

## 구조
- `shared/config.ts` — 경제/밸런스 상수 (서버·클라이언트 공용, `sim/balance_sim.py` 와 같은 값)
- `server/` — Fastify + WebSocket. 모든 계산(클릭 검증, 구매, 오프라인 생산, 파티 보너스)은 서버가 한다.
- `web/` — Vite + TypeScript + Canvas 장면.

## 검증 스크립트
서버를 띄운 상태에서 (`DB_PATH=data/test.db PORT=3417 npm start`):
```bash
node scripts/smoke.mjs   # API/WebSocket 규칙 검사
node scripts/e2e.mjs     # 브라우저 E2E (Edge 헤드리스, playwright-core)
```

다른 포트로 띄웠다면 `BASE=http://127.0.0.1:3418 node scripts/e2e.mjs` 처럼 `BASE` 환경변수를 주면 된다.
