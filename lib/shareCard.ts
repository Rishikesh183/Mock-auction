// Draws a team's squad share post onto a canvas.
// Layout, top to bottom: team-colour band (headline, team name, crew line if "top")
// → purse stats → auction buys (biggest first) → retained players in a grid
// → crew strip (if "bottom") → footer (overseas legend, "Made at" credit).
// Every block is measured first and the footer/crew space is reserved before the
// lists are laid out, so nothing can overlap: rows shrink, then lists are cut with
// "+N more" if a squad is too big for the format.
import { money, teamStats, type SquadEntry, type State } from "./engine";
import { onColor } from "./format";

/** Fixed credit line. It can be hidden on a post, not changed. */
export const CREDIT = "Made at Cricmawa Mock Auction";

const BASE_FONT = `"Segoe UI", system-ui, -apple-system, Roboto, sans-serif`;
let FONT = BASE_FONT;
export const FORMATS = { post: [1080, 1350, "Post 4:5"], square: [1080, 1080, "Square 1:1"], story: [1080, 1920, "Story 9:16"] } as const;
export type Format = keyof typeof FORMATS;
export type Theme = "team" | "dark" | "light";
export type CrewAt = "top" | "bottom" | "off";
export interface CardOptions {
  team: string;
  format: Format;
  theme: Theme;
  headline: string;
  prices: boolean;
  stats: boolean;
  /** Show the "Made at Cricmawa Mock Auction" credit. */
  credit: boolean;
  /** The team's people, captain first. */
  crew?: string[];
  crewAt: CrewAt;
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
  return { text, size: s, width: ctx.measureText(text).width };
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

/** "Rishi (C), Ankit, Sai" */
export const crewText = (crew: string[]) => crew.map((n, i) => (i === 0 && crew.length > 1 ? `${n} (C)` : n)).join(", ");

interface Box {
  /** Where the lists may draw. */
  top: number;
  bottom: number;
}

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
  const crew = (o.crew ?? []).map((x) => x.trim()).filter(Boolean);
  const crewAt: CrewAt = crew.length ? o.crewAt : "off";
  const crewLine = crewText(crew);
  const crewLabel = `TEAM ${t.short}`;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // ---- team band: content first, then the band is sized around it ----
  const SLANT = 56;
  const kicker = [o.headline.trim(), S.settings.title].filter(Boolean).join("  ·  ").toUpperCase();
  const nameSize = story ? 120 : square ? 92 : 108;
  setFont(ctx, 800, nameSize);
  const nameFit = fit(ctx, t.name.toUpperCase(), W - pad * 2, nameSize, 800, 44);
  const kickerY = pad + 26;
  const nameY = kickerY + 20 + nameFit.size * 0.92;
  const crewTopY = nameY + 58;
  const bandContentBottom = crewAt === "top" ? crewTopY + 14 : nameY + 16;
  const bandH = Math.max(story ? 320 : square ? 230 : 270, bandContentBottom + SLANT + 18);

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, bandH - SLANT);
  ctx.lineTo(0, bandH);
  ctx.closePath();
  ctx.fill();
  // darker sliver along the slant, like a broadcast lower-third
  ctx.fillStyle = mix(accent, "#000000", 0.35);
  ctx.beginPath();
  ctx.moveTo(0, bandH);
  ctx.lineTo(W, bandH - SLANT);
  ctx.lineTo(W, bandH - SLANT + 12);
  ctx.lineTo(0, bandH + 12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = onAccent;
  ctx.globalAlpha = 0.8;
  let f = fit(ctx, kicker, W - pad * 2, 26, 700);
  spaced(ctx, f.text, pad, kickerY, 3);
  ctx.globalAlpha = 1;
  setFont(ctx, 800, nameFit.size);
  ctx.fillText(nameFit.text, pad, nameY);
  if (crewAt === "top") {
    // "TEAM CSK" chip, then the names
    setFont(ctx, 800, 24);
    const chipW = ctx.measureText(crewLabel).width + 28;
    ctx.fillStyle = onAccent;
    ctx.fillRect(pad, crewTopY - 30, chipW, 40);
    ctx.fillStyle = accent;
    spaced(ctx, crewLabel, pad + 14, crewTopY - 2, 1);
    ctx.fillStyle = onAccent;
    f = fit(ctx, crewLine, W - pad * 2 - chipW - 20, 32, 600, 16);
    ctx.fillText(f.text, pad + chipW + 18, crewTopY);
  }
  let y = bandH + 44;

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

  // ---- reserve the bottom: footer line, then the crew strip above it ----
  const bought = t.squad.filter((x) => !x.retained);
  const kept = t.squad.filter((x) => x.retained);
  const legend = kept.some((s) => s.player.overseas) ? "* overseas" : "";
  const footerH = o.credit || legend ? 48 : 0;
  const crewStripH = crewAt === "bottom" ? 88 : 0;
  const box: Box = { top: y, bottom: H - pad + 8 - footerH - crewStripH - (crewStripH ? 20 : 0) };

  drawLists(ctx, { W, pad, fg, muted, rule, accent, prices: o.prices, total: t.spent, grow: story ? 1.6 : 1.3 }, bought, kept, box);

  // ---- crew strip ----
  if (crewAt === "bottom") {
    const top = H - pad + 8 - footerH - crewStripH;
    ctx.fillStyle = accent;
    ctx.fillRect(pad, top, W - pad * 2, crewStripH);
    ctx.fillStyle = onAccent;
    setFont(ctx, 800, 30);
    spaced(ctx, crewLabel, pad + 28, top + crewStripH / 2 + 11, 2);
    const labelW = ctx.measureText(crewLabel).width + 2 * crewLabel.length;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(pad + 28 + labelW + 18, top + 22, 2, crewStripH - 44);
    ctx.globalAlpha = 1;
    f = fit(ctx, crewLine, W - pad * 2 - labelW - 28 - 40 - 28, 34, 600, 16);
    ctx.fillText(f.text, pad + 28 + labelW + 40, top + crewStripH / 2 + 12);
  }

  // ---- footer ----
  if (footerH) {
    const base = H - pad + 4;
    ctx.fillStyle = muted;
    setFont(ctx, 600, 20);
    if (legend) ctx.fillText(legend, pad, base);
    if (o.credit) {
      setFont(ctx, 700, 22);
      const w = ctx.measureText(CREDIT).width;
      ctx.fillText(CREDIT, W - pad - w, base);
    }
  }
}

interface ListStyle {
  W: number;
  pad: number;
  fg: string;
  muted: string;
  rule: string;
  accent: string;
  prices: boolean;
  total: number;
  /** Largest row scale when there is room to spare. */
  grow: number;
}

const HEAD_H = 58;
const ROW_B = 64; // auction buy row at scale 1
const ROW_K = 44; // retained row at scale 1
const MIN_K = 0.62; // smallest scale that stays readable

/** Lays out the two lists inside `box`. Shrinks rows, adds columns, then cuts lists with "+N more". */
function drawLists(ctx: Ctx, st: ListStyle, bought: SquadEntry[], kept: SquadEntry[], box: Box) {
  const { W, pad, fg, muted, rule, accent } = st;
  const showBought = bought.length > 0 || kept.length === 0;
  const heads = (showBought ? HEAD_H + 12 : 0) + (kept.length ? HEAD_H : 0);
  const avail = Math.max(0, box.bottom - box.top - heads);

  const configs: [number, number][] = [[1, 2], [1, 3], [2, 3], [2, 4], [3, 4]];
  const needFor = (bc: number, kc: number, nb: number, nk: number) => Math.ceil(nb / bc) * ROW_B + Math.ceil(nk / kc) * ROW_K;
  let pick = { bc: 1, kc: 2, k: 0 };
  for (const [bc, kc] of configs) {
    const need = needFor(bc, kc, bought.length, kept.length) || 1;
    const k = Math.min(st.grow, avail / need);
    if (k > pick.k) pick = { bc, kc, k };
    if (k >= 0.8) {
      pick = { bc, kc, k };
      break;
    }
  }
  // Still too small: keep the readable minimum and show only what fits, the rest as "+N more".
  let nb = bought.length;
  let nk = kept.length;
  if (pick.k < MIN_K) {
    pick.k = MIN_K;
    const fits = (b: number, k: number) => needFor(pick.bc, pick.kc, b, k) * MIN_K <= avail;
    // a "+N more" line takes one row slot in each cut list
    while (nk > 0 && !fits(nb, nk)) nk--;
    while (nb > 0 && !fits(nb, nk)) nb--;
    if (nk < kept.length) nk = Math.max(0, nk - 1);
    if (nb < bought.length) nb = Math.max(0, nb - 1);
  }
  const rb = ROW_B * pick.k;
  const rk = ROW_K * pick.k;
  let y = box.top;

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
    y += HEAD_H;
  };
  const more = (n: number, x: number, ry: number, rh: number, size: number) => {
    ctx.fillStyle = muted;
    setFont(ctx, 700, size);
    ctx.fillText(`+${n} more`, x, ry + rh / 2 + size * 0.36);
  };

  if (showBought) {
    sectionHead("BOUGHT AT AUCTION", st.prices && bought.length ? `${bought.length}  ·  ${money(st.total)}` : String(bought.length));
    if (!bought.length) {
      ctx.fillStyle = muted;
      setFont(ctx, 600, 32);
      ctx.fillText("No buys yet.", pad, y + 30);
    }
    const slots = nb + (nb < bought.length ? 1 : 0);
    const perCol = Math.max(1, Math.ceil(slots / pick.bc));
    const gap = 32;
    const colW = (W - pad * 2 - gap * (pick.bc - 1)) / pick.bc;
    const size = Math.max(16, Math.min(40, rb * 0.5));
    for (let i = 0; i < slots; i++) {
      const x = pad + Math.floor(i / perCol) * (colW + gap);
      const ry = y + (i % perCol) * rb;
      if (i === nb) {
        more(bought.length - nb, x, ry, rb, size * 0.8);
        continue;
      }
      const s = bought[i];
      const mid = ry + rb / 2 + size * 0.36;
      ctx.fillStyle = rule;
      ctx.fillRect(x, ry + rb - 1, colW, 1);
      let priceW = 0;
      if (st.prices) {
        setFont(ctx, 800, size * 1.05);
        const pr = money(s.price);
        priceW = ctx.measureText(pr).width;
        ctx.fillStyle = fg;
        ctx.fillText(pr, x + colW - priceW, mid);
      }
      const room = colW - priceW - 24;
      const tags = [s.player.role, tagsOf(s)].filter(Boolean).join(" · ").toUpperCase();
      setFont(ctx, 700, size * 0.58);
      const tagW = tags ? ctx.measureText(tags).width + 16 : 0;
      setFont(ctx, 700, size);
      const nameW = ctx.measureText(s.player.name).width;
      // Tags only when the full name still fits next to them.
      const withTags = tags && nameW + tagW <= room;
      ctx.fillStyle = fg;
      const n = fit(ctx, s.player.name, room, size, 700, Math.round(size * 0.7));
      ctx.fillText(n.text, x, mid);
      if (withTags) {
        ctx.fillStyle = muted;
        setFont(ctx, 700, size * 0.58);
        spaced(ctx, tags, x + n.width + 14, mid - 1, 1);
      }
    }
    y += Math.max(perCol * rb, bought.length ? 0 : 48) + 12;
  }

  if (kept.length) {
    sectionHead("RETAINED", String(kept.length));
    const slots = nk + (nk < kept.length ? 1 : 0);
    const perCol = Math.max(1, Math.ceil(slots / pick.kc));
    const gap = 28;
    const colW = (W - pad * 2 - gap * (pick.kc - 1)) / pick.kc;
    const size = Math.max(14, Math.min(30, rk * 0.52));
    for (let i = 0; i < slots; i++) {
      const x = pad + Math.floor(i / perCol) * (colW + gap);
      const ry = y + (i % perCol) * rk;
      if (i === nk) {
        more(kept.length - nk, x, ry, rk, size * 0.9);
        continue;
      }
      const s = kept[i];
      const mid = ry + rk / 2 + size * 0.36;
      let priceW = 0;
      if (st.prices) {
        setFont(ctx, 600, size * 0.85);
        const pr = money(s.price);
        priceW = ctx.measureText(pr).width + 10;
        ctx.fillStyle = muted;
        ctx.fillText(pr, x + colW - priceW + 10, mid);
      }
      ctx.fillStyle = fg;
      const name = s.player.overseas ? `${s.player.name} *` : s.player.name;
      const n = fit(ctx, name, colW - priceW - 8, size, 600, Math.round(size * 0.75));
      ctx.fillText(n.text, x, mid);
    }
  }
}

/** Renders a card off-screen and returns it as a PNG. */
export function cardBlob(S: State, o: CardOptions): Promise<Blob> {
  const c = document.createElement("canvas");
  drawCard(c, S, o);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Could not create image"))), "image/png"));
}
