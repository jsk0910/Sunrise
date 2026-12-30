import { STAR_SKINS } from "../../shared/config";

export const CARD_THEMES = [
  { id: "sunrise", name: "금빛 일출", colors: ["#101b3b", "#65446e", "#ee9565", "#ffdc9b", "#38526e", "#11253f"] },
  { id: "blue", name: "푸른 새벽", colors: ["#101c3e", "#384e80", "#85a7c6", "#f4dcba", "#355e7b", "#142c49"] },
  { id: "rose", name: "분홍 노을", colors: ["#2c193a", "#925c83", "#de98a1", "#ffdfbc", "#655270", "#29283f"] },
] as const;

export interface CompletionCard {
  roomName: string;
  finishedAt: number;
  duration: string;
  members: number;
  light: string;
  skin: string;
  wish?: string;
  theme?: string;
  heading?: string;
  decoration?: boolean;
  border?: boolean;
  showRecord?: boolean;
}

/** A deterministic, private-by-default export. Never reads the live wish globe. */
export function drawCompletionCard(canvas: HTMLCanvasElement, card: CompletionCard) {
  const x = canvas.getContext("2d")!;
  const W = 1080, H = 1350;
  canvas.width = W; canvas.height = H;
  const font = '"Pretendard Variable","Malgun Gothic",system-ui,sans-serif';
  const colors = (CARD_THEMES.find(t => t.id === card.theme) ?? CARD_THEMES[0]).colors;
  const sky = x.createLinearGradient(0, 0, 0, 790);
  sky.addColorStop(0, colors[0]); sky.addColorStop(.45, colors[1]); sky.addColorStop(.8, colors[2]); sky.addColorStop(1, colors[3]);
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  const skin = STAR_SKINS.find(s => s.id === card.skin) ?? STAR_SKINS[0];
  x.fillStyle = skin.color; x.font = `24px ${font}`; x.textAlign = "center";
  for (let i = 0; i < (card.decoration === false ? 0 : 24); i++) {
    const px = 45 + ((i * 173) % 990), py = 35 + ((i * 97) % 370);
    x.globalAlpha = .15 + (i % 3) * .1;
    x.fillText(skin.glyph, px, py);
  }
  x.globalAlpha = 1;
  const glow = x.createRadialGradient(540, 730, 60, 540, 730, 460);
  glow.addColorStop(0, "rgba(255,239,183,.9)"); glow.addColorStop(1, "rgba(255,220,140,0)");
  x.fillStyle = glow; x.fillRect(0, 320, W, 600);
  x.fillStyle = "#fff2be"; x.beginPath(); x.arc(540, 685, 126, 0, Math.PI * 2); x.fill();
  const sea = x.createLinearGradient(0, 790, 0, H);
  sea.addColorStop(0, colors[4]); sea.addColorStop(1, colors[5]);
  x.fillStyle = sea; x.fillRect(0, 790, W, H - 790);
  for (let i = 0; i < 32; i++) {
    const spread = 16 + i * 3;
    x.fillStyle = `rgba(255,220,157,${.5 * (1 - i / 36)})`;
    x.fillRect(540 - spread + Math.sin(i * 1.7) * 18, 799 + i * 8, spread * 2, 2 + i % 2);
  }
  const shoreline = (offset: number) => {
    x.beginPath(); x.moveTo(0, 1090 + offset);
    x.bezierCurveTo(270, 1120 + offset, 650, 1105 + offset, W, 1175 + offset);
  };
  shoreline(0); x.lineTo(W, H); x.lineTo(0, H); x.closePath();
  const sand = x.createLinearGradient(0, 1090, 0, H);
  sand.addColorStop(0, "#a5a79e"); sand.addColorStop(.25, "#cbbda3"); sand.addColorStop(1, "#e3d4b9");
  x.fillStyle = sand; x.fill();
  shoreline(6); x.strokeStyle = "rgba(74,94,104,.35)"; x.lineWidth = 20; x.stroke();
  shoreline(-3); x.strokeStyle = "rgba(237,242,236,.6)"; x.lineWidth = 3; x.stroke();
  for (let i = 0; i < 1100; i++) {
    const px = (i * 197.3) % W, py = 1185 + (i * 53.7) % 165;
    x.fillStyle = i % 2 ? "rgba(60,67,72,.12)" : "rgba(255,247,224,.25)";
    x.fillRect(px, py, 1.3, .8);
  }
  x.textAlign = "center"; x.fillStyle = "#fff4df";
  x.font = `600 32px ${font}`; x.fillText((card.heading || "Sunrise 2026").trim() || "Sunrise 2026", W / 2, 105, W - 140);
  x.font = `800 112px ${font}`; x.fillText(card.light, W / 2, 250);
  x.font = `500 29px ${font}`; x.fillText("함께 모은 빛 · 일출 완료", W / 2, 308);
  const message = card.wish || "우리의 빛으로\n해가 떠올랐어요";
  let size = card.wish ? 46 : 52;
  x.font = `700 ${size}px ${font}`;
  const messageWidth = () => {
    const max = W - 160;
    const measured = x.measureText(message).width;
    return card.wish ? Math.min(max, measured / Math.max(1, Math.ceil(measured / max)) + 70) : max;
  };
  while (size > 28 && fitLines(x, message, messageWidth(), 100).length > 3) {
    size -= 2; x.font = `700 ${size}px ${font}`;
  }
  const lines = fitLines(x, message, messageWidth(), 4);
  const lineHeight = size * 1.35;
  const firstY = 449 - (lines.length - 1) * lineHeight / 2;
  lines.forEach((line, i) => x.fillText(line, W / 2, firstY + i * lineHeight));
  x.fillStyle = "#fff4df"; x.font = `600 28px ${font}`;
  if (card.showRecord !== false) x.fillText(`${card.members}명이 함께${card.duration ? ` · ${card.duration}` : ""}`, W / 2, 1035);
  x.fillStyle = "#273448"; x.font = `700 35px ${font}`;
  x.fillText(fitLines(x, card.roomName, W - 140, 1)[0], W / 2, 1240);
  x.font = `500 25px ${font}`;
  x.fillText(`${new Date(card.finishedAt).toLocaleDateString("ko-KR")} · Sunrise 2026`, W / 2, 1295);
  if (card.border) {
    x.strokeStyle = "rgba(255,244,216,.6)"; x.lineWidth = 2;
    x.strokeRect(32, 32, W - 64, H - 64);
    x.fillStyle = skin.color; x.font = `26px ${font}`;
    for (const px of [32, W - 32]) for (const py of [42, H - 25]) x.fillText("✧", px, py);
  }
}

function fitLines(x: CanvasRenderingContext2D, text: string, width: number, limit: number) {
  const lines: string[] = []; let line = "";
  for (const ch of text) {
    if (ch === "\n") { lines.push(line.trimEnd()); line = ""; }
    else if (x.measureText(line + ch).width > width) {
      const space = line.lastIndexOf(" ");
      if (space > 0) { lines.push(line.slice(0, space)); line = line.slice(space + 1) + ch; }
      else { lines.push(line); line = ch; }
    } else if (line || ch !== " ") line += ch;
  }
  if (line) lines.push(line);
  if (lines.length > limit) {
    let last = lines[limit - 1];
    while (last && x.measureText(last + "…").width > width) last = Array.from(last).slice(0, -1).join("");
    lines[limit - 1] = last + "…";
  }
  return lines.slice(0, limit);
}
