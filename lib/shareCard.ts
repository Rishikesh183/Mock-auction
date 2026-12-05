// Draws a team's squad share post onto a canvas.
// Layout: team-colour band (name + members) → purse stats → auction buys (the story
// of the day, biggest first) → retained players in a compact grid → watermark.
import { money, teamStats, type SquadEntry, type State } from "./engine";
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
  /** Names of the team's members (shown under the team name). */
  members?: string[];
  /** CSS font-family to draw with (the page's display font); falls back to system fonts. */
  font?: string;
}

type Ctx = CanvasRenderingContext2D;
const setFont = (ctx: Ctx, weight: number, size: number) => (ctx.font = `${weight} ${size}px ${FONT}`);

/** Shrinks the font until `text` fits `maxW`, then truncates with an ellipsis. */
function fit(ctx: Ctx, text: string, maxW: number, size: number, weight = 700, min = 14) {
  let s = size;
  setFont(ctx, weight, s);
  while (ctx.measureText(text).width > maxW && s > min) setFont(ctx, weight, (s -= 2));
  if (ctx.measureText(text).width > maxW) {
    while (text.length > 1 && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
    text += "…";
  }
  return { text, size: s };
}
function spaced(ctx: Ctx, text: string, x: number, y: number, spacing: number) {
  // Browsers without canvas letterSpacing simply draw without the extra spacing.
  ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(text, x, y);
  ctx.letterSpacing = "0px";
}
function mix(hex: string, other: string, t: number) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(other.slice(1), 16);
  const c = [16, 8, 0].map((sh) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t));
  return `rgb(${c.join(",")})`;
}
const tagsOf = (s: SquadEntry) =>
  [s.player.overseas ? "OS" : "", s.player.keeper && !/keeper/i.test(s.player.role ?? "") ? "WK" : ""].filter(Boolean).join(" · ");

export function drawCard(canvas: HTMLCanvasElement, S: State, o: CardOptions) {
  FONT = o.font ? `${o.font}, ${BASE_FONT}` : BASE_FONT;
  const t = teamStats(S, o.team);
  const [W, H] = FORMATS[o.format];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";
  if (!t) {
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const light = o.theme === "light";
  const accent = t.color;
  const onAccent = onColor(accent);
  const bg = o.theme === "team" ? mix(accent, "#07090d", 0.86) : light ? "#f3f1ea" : "#0b0d12";
  const fg = light ? "#12151c" : "#ffffff";
  const muted = light ? "#5d6573" : "rgba(255,255,255,0.62)";
  const rule = light ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)";
  const pad = 64;
  const story = o.format === "story";
  const square = o.format === "square";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // ---- team band (slanted bottom edge) ----
  const members = (o.members?.length ? o.members : t.owner ? [t.owner] : []).join("  ·  ");
  const bandH = (story ? 400 : square ? 268 : 316) + (members ? 0 : -40);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, bandH - 56);
  ctx.lineTo(0, bandH);
  ctx.closePath();
  ctx.fill();
  // darker sliver along the slant, like a broadcast lower-third
  ctx.fillStyle = mix(accent, "#000000", 0.35);
  ctx.beginPath();
  ctx.moveTo(0, bandH);
  ctx.lineTo(W, bandH - 56);
  ctx.lineTo(W, bandH - 44);
  ctx.lineTo(0, bandH + 12);
  ctx.closePath();
  ctx.fill();

  let y = pad + 26;
  ctx.fillStyle = onAccent;
  ctx.globalAlpha = 0.8;
  const kicker = [o.headline.trim(), S.settings.title].filter(Boolean).join("  ·  ").toUpperCase();
  let f = fit(ctx, kicker, W - pad * 2, 26, 700);
  spaced(ctx, f.text, pad, y, 3);
  ctx.globalAlpha = 1;
  y += 20;
  f = fit(ctx, t.name.toUpperCase(), W - pad * 2, story ? 120 : square ? 96 : 108, 800, 44);
  y += f.size * 0.92;
  ctx.fillText(f.text, pad, y);
  if (members) {
    y += 52;
    ctx.globalAlpha = 0.88;
    f = fit(ctx, members, W - pad * 2 - 80, 32, 600, 18);
    ctx.fillText(f.text, pad, y);
    ctx.globalAlpha = 1;
  }
  y = bandH + 40;

  // ---- stats ----
  if (o.stats) {
    const items: [string, string][] = [
      ["PURSE LEFT", money(t.remaining)],
      ["SPENT", money(t.spent)],
      ["SQUAD", `${t.count}/${S.settings.maxSquad}`],
      ["OVERSEAS", `${t.overseas}/${S.settings.maxOverseas}`],
    ];
    const cw = (W - pad * 2) / items.length;
    items.forEach(([label, value], i) => {
      const x = pad + i * cw + (i ? 24 : 0);
      if (i) {
        ctx.fillStyle = rule;
        ctx.fillRect(pad + i * cw, y, 2, 92);
      }
      ctx.fillStyle = muted;
      setFont(ctx, 700, 20);
      spaced(ctx, label, x, y + 22, 2);
      ctx.fillStyle = fg;
      const v = fit(ctx, value, cw - 32, i === 0 ? 60 : 52, 800, 24);
      ctx.fillText(v.text, x, y + 84);
    });
    y += 92 + 36;
  }

  // ---- layout of the two lists ----
  const bought = t.squad.filter((x) => !x.retained);
  const kept = t.squad.filter((x) => x.retained);
  const showWm = o.watermark && !!S.settings.watermark;
  const legend = kept.some((s) => s.player.overseas) ? "* overseas" : "";
  const bottom = H - pad - (showWm || legend ? 56 : 0);
  const headH = 58;
  const avail = bottom - y - (bought.length || !kept.length ? headH : 0) - (kept.length ? headH + 12 : 0);
  const configs = [
    [1, 2], [1, 3], [2, 3], [2, 4],
  ];
  let best = { bc: 1, kc: 2, k: 0 };
  for (const [bc, kc] of configs) {
    const need = Math.ceil(bought.length / bc) * 64 + Math.ceil(kept.length / kc) * 44 || 1;
    const k = Math.min(1.3, avail / need); // grow rows a little to fill tall formats
    best = { bc, kc, k };
    if (k >= 0.8) break;
  }
  const rb = 64 * best.k;
  const rk = 44 * best.k;

  const sectionHead = (label: string, right: string) => {
    ctx.fillStyle = accent;
    ctx.fillRect(pad, y + 8, 8, 30);
    ctx.fillStyle = fg;
    setFont(ctx, 800, 30);
    spaced(ctx, label, pad + 22, y + 36, 2);
    ctx.fillStyle = muted;
    setFont(ctx, 700, 26);
    const w = ctx.measureText(right).width;
    ctx.fillText(right, W - pad - w, y + 36);
    y += headH;
  };

  // ---- auction buys ----
  if (bought.length || !kept.length) {
    sectionHead("BOUGHT AT AUCTION", o.prices && bought.length ? `${bought.length}  ·  ${money(t.spent)}` : String(bought.length));
    if (!bought.length) {
      ctx.fillStyle = muted;
      setFont(ctx, 600, 32);
      ctx.fillText("No buys yet.", pad, y + 30);
    }
    const perCol = Math.ceil(bought.length / best.bc);
    const gap = 32;
    const colW = (W - pad * 2 - gap * (best.bc - 1)) / best.bc;
    const size = Math.max(16, Math.min(40, rb * 0.5));
    bought.forEach((s, i) => {
      const x = pad + Math.floor(i / perCol) * (colW + gap);
      const ry = y + (i % perCol) * rb;
      const mid = ry + rb / 2 + size * 0.36;
      // row: rule, name, tags, price
      ctx.fillStyle = rule;
      ctx.fillRect(x, ry + rb - 1, colW, 1);
      let priceW = 0;
      if (o.prices) {
        setFont(ctx, 800, size * 1.05);
        const pr = money(s.price);
        priceW = ctx.measureText(pr).width;
        ctx.fillStyle = fg;
        ctx.fillText(pr, x + colW - priceW, mid);
      }
      const tags = [s.player.role, tagsOf(s)].filter(Boolean).join(" · ").toUpperCase();
      setFont(ctx, 700, size * 0.58);
      const tagW = tags ? ctx.measureText(tags).width + 16 : 0;
      ctx.fillStyle = fg;
      const n = fit(ctx, s.player.name, colW - priceW - tagW - 24, size, 700, 12);
      ctx.fillText(n.text, x, mid);
      if (tags) {
        const nx = x + ctx.measureText(n.text).width + 14;
        ctx.fillStyle = muted;
        setFont(ctx, 700, size * 0.58);
        spaced(ctx, tags, nx, mid - 1, 1);
      }
    });
    y += perCol * rb + 12;
  }

  // ---- retained ----
  if (kept.length) {
    sectionHead("RETAINED", String(kept.length));
    const perCol = Math.ceil(kept.length / best.kc);
    const gap = 28;
    const colW = (W - pad * 2 - gap * (best.kc - 1)) / best.kc;
    const size = Math.max(14, Math.min(30, rk * 0.52));
    kept.forEach((s, i) => {
      const x = pad + Math.floor(i / perCol) * (colW + gap);
      const ry = y + (i % perCol) * rk;
      const mid = ry + rk / 2 + size * 0.36;
      let priceW = 0;
      if (o.prices) {
        setFont(ctx, 600, size * 0.85);
        const pr = money(s.price);
        priceW = ctx.measureText(pr).width + 10;
        ctx.fillStyle = muted;
        ctx.fillText(pr, x + colW - priceW + 10, mid);
      }
      ctx.fillStyle = fg;
      const name = s.player.overseas ? `${s.player.name} *` : s.player.name;
      const n = fit(ctx, name, colW - priceW - 8, size, 600, 12);
      ctx.fillText(n.text, x, mid);
    });
    y += perCol * rk;
  }

  // ---- footer ----
  ctx.fillStyle = muted;
  setFont(ctx, 600, 20);
  if (legend) ctx.fillText(legend, pad, H - pad + 4);
  if (showWm) {
    const w = fit(ctx, S.settings.watermark, W - pad * 2 - 200, 22, 700);
    const ww = ctx.measureText(w.text).width;
    ctx.fillText(w.text, W - pad - ww, H - pad + 4);
  }
}
