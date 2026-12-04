// Draws the squad share post onto a canvas (ported from the original share page).
import { money, teamStats, type State } from "./engine";
import { onColor } from "./format";

const BASE_FONT = `"Segoe UI", system-ui, -apple-system, Roboto, sans-serif`;
let FONT = BASE_FONT;
export const FORMATS = { post: [1080, 1350, "Post 4:5"], square: [1080, 1080, "Square 1:1"], story: [1080, 1920, "Story 9:16"] } as const;
export type Format = keyof typeof FORMATS;
export type Theme = "team" | "dark" | "light";
export interface CardOptions {
  team: string;
  format: Format;
  theme: Theme;
  headline: string;
  prices: boolean;
  stats: boolean;
  watermark: boolean;
  /** CSS font-family to draw with (the page's display font); falls back to system fonts. */
  font?: string;
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 700, min = 14) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxW && s > min) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  if (ctx.measureText(text).width > maxW) {
    while (text.length > 1 && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
    text += "…";
  }
  return { text, size: s };
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function mix(hex: string, other: string, t: number) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(other.slice(1), 16);
  const c = [16, 8, 0].map((sh) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t));
  return `rgb(${c.join(",")})`;
}

export function drawCard(canvas: HTMLCanvasElement, S: State, o: CardOptions) {
  FONT = o.font ? `${o.font}, ${BASE_FONT}` : BASE_FONT;
  const t = teamStats(S, o.team);
  const [W, H] = FORMATS[o.format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  if (!t) {
    ctx.fillStyle = "#0b0e13";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const theme = o.theme;
  const light = theme === "light";
  const fg = light ? "#10131a" : "#ffffff";
  const muted = light ? "#5b6472" : "rgba(255,255,255,0.7)";
  const accent = t.color;
  const pad = 64;

  // background
  if (theme === "team") {
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, mix(accent, "#000000", 0.15));
    g.addColorStop(0.55, mix(accent, "#0b0e13", 0.75));
    g.addColorStop(1, "#07090d");
    ctx.fillStyle = g;
  } else ctx.fillStyle = light ? "#f6f4ef" : "#0b0e13";
  ctx.fillRect(0, 0, W, H);
  // decorative stripes
  ctx.save();
  ctx.globalAlpha = light ? 0.12 : 0.1;
  ctx.fillStyle = light ? accent : "#ffffff";
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(W - 380 + i * 90, 0);
    ctx.lineTo(W - 330 + i * 90, 0);
    ctx.lineTo(W - 630 + i * 90, H * 0.45);
    ctx.lineTo(W - 680 + i * 90, H * 0.45);
    ctx.fill();
  }
  ctx.restore();
  if (theme !== "team") {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 14);
  }

  // header
  let y = pad + 10;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = muted;
  let f = fit(ctx, S.settings.title.toUpperCase(), W - pad * 2 - 220, 30, 700);
  ctx.fillText(f.text, pad, y + 24);
  // headline pill
  const headline = o.headline.trim().toUpperCase();
  if (headline) {
    ctx.font = `800 26px ${FONT}`;
    const hw = ctx.measureText(headline).width + 40;
    ctx.fillStyle = light ? accent : "#ffffff";
    roundRect(ctx, W - pad - hw, y - 8, hw, 46, 23);
    ctx.fill();
    ctx.fillStyle = light ? onColor(accent) : "#0b0e13";
    ctx.fillText(headline, W - pad - hw + 20, y + 24);
  }
  y += 50;
  f = fit(ctx, t.name.toUpperCase(), W - pad * 2, o.format === "story" ? 104 : 92, 900, 40);
  ctx.fillStyle = fg;
  ctx.fillText(f.text, pad, y + f.size * 0.9);
  y += f.size * 0.9 + 18;
  if (t.owner) {
    ctx.fillStyle = muted;
    f = fit(ctx, `Owned by ${t.owner}`, W - pad * 2, 32, 600);
    ctx.fillText(f.text, pad, y + 30);
    y += 44;
  }
  y += 24;

  // stats
  if (o.stats) {
    const items = [
      ["SQUAD", String(t.count)],
      ["AUCTION SPEND", money(t.spent)],
      ["PURSE LEFT", money(t.remaining)],
      ["OVERSEAS", String(t.overseas)],
    ];
    const gap = 16;
    const bw = (W - pad * 2 - gap * 3) / 4;
    items.forEach(([label, value], i) => {
      const x = pad + i * (bw + gap);
      ctx.fillStyle = light ? "#ffffff" : "rgba(255,255,255,0.08)";
      roundRect(ctx, x, y, bw, 104, 18);
      ctx.fill();
      ctx.fillStyle = muted;
      ctx.font = `700 18px ${FONT}`;
      ctx.fillText(label, x + 20, y + 36);
      ctx.fillStyle = fg;
      const v = fit(ctx, value, bw - 40, 38, 800, 20);
      ctx.fillText(v.text, x + 20, y + 82);
    });
    y += 104 + 30;
  }

  // squad list
  const wmH = o.watermark && S.settings.watermark ? 70 : 0;
  const bottom = H - pad - wmH;
  const squad = t.squad;
  const avail = bottom - y;
  if (!squad.length) {
    ctx.fillStyle = muted;
    ctx.font = `600 36px ${FONT}`;
    ctx.fillText("No players bought yet.", pad, y + 60);
  } else {
    const cols = squad.length * 58 <= avail ? 1 : 2;
    const perCol = Math.ceil(squad.length / cols);
    const rowH = Math.min(cols === 1 ? 70 : 64, avail / perCol);
    const colGap = 24;
    const colW = (W - pad * 2 - colGap * (cols - 1)) / cols;
    const size = Math.max(16, Math.min(32, rowH * 0.42));
    const topBuy = squad.find((x) => !x.retained);
    squad.forEach((s, i) => {
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const x = pad + col * (colW + colGap);
      const ry = y + row * rowH;
      const top = s === topBuy;
      const hi = theme === "team" ? "#ffffff" : accent;
      ctx.fillStyle = top ? hi : light ? "#ffffff" : "rgba(255,255,255,0.06)";
      roundRect(ctx, x, ry + 3, colW, rowH - 6, Math.min(14, rowH / 3));
      ctx.fill();
      const txt = top ? (theme === "team" ? "#10131a" : onColor(accent)) : fg;
      const mid = ry + rowH / 2 + size * 0.35;
      // index
      ctx.fillStyle = top ? txt : muted;
      ctx.font = `700 ${size * 0.8}px ${FONT}`;
      ctx.fillText(String(i + 1).padStart(2, "0"), x + 16, mid);
      // tags
      const tags = ([s.player?.overseas ? "OS" : null, s.player?.keeper ? "WK" : null, s.retained ? (s.traded ? "TRADED" : "RTN") : "NEW"].filter(Boolean) as string[]);
      ctx.font = `800 ${size * 0.55}px ${FONT}`;
      const tagW = tags.reduce((n, tg) => n + ctx.measureText(tg).width + 18, 0);
      // price
      let priceW = 0;
      if (o.prices) {
        ctx.font = `800 ${size}px ${FONT}`;
        const pr = money(s.price);
        priceW = ctx.measureText(pr).width;
        ctx.fillStyle = txt;
        ctx.fillText(pr, x + colW - 16 - priceW, mid);
      }
      // name
      const nameX = x + 16 + size * 1.6;
      const maxName = colW - (nameX - x) - priceW - tagW - 40;
      ctx.fillStyle = txt;
      const n = fit(ctx, s.player?.name ?? s.playerId, maxName, size, 700, 12);
      ctx.fillText(n.text, nameX, mid);
      let tx = nameX + ctx.measureText(n.text).width + 10;
      ctx.font = `800 ${size * 0.55}px ${FONT}`;
      for (const tg of tags) {
        const w = ctx.measureText(tg).width + 12;
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = txt;
        ctx.lineWidth = 2;
        roundRect(ctx, tx, mid - size * 0.62, w, size * 0.78, 6);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = txt;
        ctx.fillText(tg, tx + 6, mid - size * 0.06);
        tx += w + 6;
      }
    });
  }

  // watermark
  if (wmH) {
    ctx.fillStyle = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.16)";
    ctx.fillRect(pad, H - pad - 34, W - pad * 2, 2);
    ctx.fillStyle = muted;
    const wm = fit(ctx, S.settings.watermark, W - pad * 2, 24, 600);
    const ww = ctx.measureText(wm.text).width;
    ctx.fillText(wm.text, (W - ww) / 2, H - pad + 6);
  }
}
