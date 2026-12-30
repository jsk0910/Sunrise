# 한 해의 첫 빛 — 프로덕션 이미지 (Railway 등)
# node:sqlite 는 Node 22.13+ 에서 플래그 없이 쓸 수 있다.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/tsconfig.json ./
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/web/dist ./web/dist
# 볼륨(/data)이 root 소유로 마운트되므로 root 로 실행한다. 컨테이너 안에서만 쓴다.
EXPOSE 3417
CMD ["node_modules/.bin/tsx", "server/index.ts"]
