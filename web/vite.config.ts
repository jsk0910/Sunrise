import { defineConfig } from "vite";

const target = process.env.API_TARGET ?? "http://127.0.0.1:3417";

export default defineConfig({
  server: {
    port: 5417,
    fs: { allow: [".."] },
    proxy: {
      "/api": target,
      "/ws": { target, ws: true },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
