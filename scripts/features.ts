// Isolated economic/persistence checks. Never opens the player's database.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { Conn } from "../server/game.js";

if (process.argv[2] === "reload") {
  const { loadRoom, cosmeticsFor } = await import("../server/game.js");
  const r = loadRoom(process.argv[3])!;
  assert(r.state.burstUntil > Date.now());
  assert(r.state.cooldowns.ritual > Date.now());
  assert.equal(cosmeticsFor(process.argv[4]).equipped, "gold");
  console.log("PASS restart preserves buff, cooldowns and skin");
} else {
  const dir = mkdtempSync(join(tmpdir(), "sunrise-features-"));
  process.env.DB_PATH = join(dir, "test.db");
  const g = await import("../server/game.js");
  const { db } = await import("../server/db.js");
  const { TARGET } = await import("../shared/config.js");
  const user = g.createUser(), other = g.createUser();
  const room = g.createRoom(user.id, "feature test", "private");
  const messages: any[] = [], otherMessages: any[] = [];
  const client = (id: string, msgs: any[]): Conn => ({userId: id, nickname: "test", roomId: null, lastClickAt: Date.now(), clickBudget: 24, ws: {readyState: 1, send: (s: string) => msgs.push(JSON.parse(s))} as any});
  const a = client(user.id, messages), secondTab = client(user.id, otherMessages), b = client(other.id, []);
  g.registerClient(a); g.registerClient(secondTab);
  g.enterRoom(a, room.id); g.enterRoom(secondTab, room.id);
  assert.equal(messages.at(-1).online, 1);
  assert.equal(g.handleBurst(a, "fake"), "사용할 수 없어요.");
  assert(g.handleBurst(a, "firework"));
  room.state.vault = 10000; room.state.total = 10000;
  assert.equal(g.handleBurst(a, "firework"), null);
  assert.equal(room.state.vault, 10400);
  assert.equal(room.state.total, 10500);
  assert.equal(messages.filter(m => m.t === "burst").length, 1);
  assert(g.handleBurst(secondTab, "firework"));
  assert.equal(room.state.vault, 10400);
  console.log("PASS burst cost, reward, shared cooldown and unique online count");
  g.joinRoom(room, other.id); g.enterRoom(b, room.id);
  room.buyMode = "owner";
  assert(g.handleBurst(b, "solidarity"));
  room.buyMode = "anyone";
  room.state.vault = 10000;
  assert.equal(g.handleBurst(a, "solidarity"), null);
  assert.equal(room.state.vault, 10300);
  for (let i = 0; i < 5; i++) {
    const u = g.createUser(); g.joinRoom(room, u.id); g.enterRoom(client(u.id, []), room.id);
  }
  room.state.cooldowns.solidarity = 0; room.state.vault = 10000;
  assert.equal(g.handleBurst(a, "solidarity"), null);
  assert.equal(room.state.vault, 10900); // 1% cost + capped 10% reward
  // Restore two accounts for the click multiplier checks.
  for (const c of [...room.conns]) if (![user.id, other.id].includes(c.userId)) g.leaveRoom(c);
  room.state.vault = 10000;
  assert.equal(g.handleBurst(a, "ritual"), null);
  assert.equal(room.state.vault, 9995);
  const before = room.state.total;
  g.handleClick(a, 1);
  assert.equal(room.state.total - before, 25); // click 1 × party 5 × ritual 5
  room.state.burstUntil = Date.now() - 1;
  const expiredBefore = room.state.total;
  g.handleClick(a, 1);
  assert.equal(room.state.total - expiredBefore, 5);
  console.log("PASS permissions, solidarity uses distinct users, ritual multiplier and expiry");
  room.state.vault = 0; room.state.cooldowns.ritual = 0;
  assert(g.handleBurst(a, "ritual"));
  assert.equal(room.state.cooldowns.ritual, 0);
  assert(g.handleSkin(a, "equip", "gold"));
  assert(g.handleSkin(a, "buy", "gold"));
  db.prepare("UPDATE users SET sun=50 WHERE id=?").run(user.id);
  assert.equal(g.handleSkin(a, "buy", "gold"), null);
  assert.equal(g.handleSkin(secondTab, "buy", "gold"), null);
  assert.equal(g.cosmeticsFor(user.id).sun, 30);
  assert.equal(g.handleSkin(a, "equip", "gold"), null);
  assert.equal(otherMessages.filter(m => m.t === "profile").at(-1).equipped, "gold");
  assert.equal(g.handleSkin(a, "equip", "basic"), null);
  assert.equal(g.handleSkin(a, "equip", "gold"), null);
  assert(g.handleSkin(a, "buy", "invalid"));
  console.log("PASS skin ownership, insufficient funds, duplicate requests and cross-tab sync");
  room.state.burstUntil = Date.now() + 60000;
  room.state.cooldowns.ritual = Date.now() + 3600000;
  g.persist(room);
  const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/features.ts", "reload", room.id, user.id], {encoding: "utf8", env: process.env});
  assert.equal(child.status, 0, child.stderr);
  console.log(child.stdout.trim());
  const legacyId = g.createRoom(user.id, "legacy", "solo").id;
  // Load a room that only exists in the DB to exercise legacy defaults.
  const legacyRow = db.prepare("SELECT * FROM rooms WHERE id=?").get(legacyId) as any;
  const state = JSON.parse(legacyRow.state); delete state.burstUntil; delete state.cooldowns;
  db.prepare("INSERT INTO rooms SELECT ?, 'OLD123', name, kind, owner_id, buy_mode, status, ?, created_at, finished_at FROM rooms WHERE id=?")
    .run("legacy-copy", JSON.stringify(state), legacyId);
  assert.deepEqual(g.loadRoom("legacy-copy")!.state.cooldowns, {});
  assert.equal(g.loadRoom("legacy-copy")!.state.burstUntil, 0);
  console.log("PASS legacy room state compatibility");
  room.state.cooldowns.firework = 0;
  room.state.vault = 10000; room.state.total = TARGET - 100;
  assert.equal(g.handleBurst(a, "firework"), null);
  assert.equal(room.status, "archived");
  assert(g.handleBurst(a, "ritual"));
  console.log("PASS burst reaching sunrise and archived-room rejection");
  g.unregisterClient(a); g.unregisterClient(secondTab);
  db.close();
  rmSync(dir, {recursive: true});
}
