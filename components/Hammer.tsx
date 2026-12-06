"use client";
import { useEffect, useRef, useState } from "react";
import { money, playerById, teamById, type AuctionEvent, type State } from "@/lib/engine";
import { teamVars } from "./ui";

// ---------- sound ----------
// Sounds: Mixkit "Hammer hit on wood", "Huge crowd cheering victory" and "Losing piano"
// (Mixkit Sound Effects Free License: free, no attribution), mixed into one file each.
const KEY = "mock-sound";
const BLOCKED = "mock-sound-blocked";
let audios: Record<"sold" | "unsold", HTMLAudioElement> | null = null;

function sounds() {
  if (!audios) {
    audios = { sold: new Audio("/sounds/sold.mp3"), unsold: new Audio("/sounds/unsold.mp3") };
    for (const a of Object.values(audios)) {
      a.preload = "auto";
      a.volume = 0.85;
    }
  }
  return audios;
}
const soundOn = () => typeof localStorage === "undefined" || localStorage.getItem(KEY) !== "off";

function playHammer(type: "sold" | "unsold") {
  if (!soundOn()) return;
  const a = sounds()[type];
  a.currentTime = 0;
  // Browsers block sound until the visitor has clicked the page once: say so on the toggle.
  a.play().catch(() => window.dispatchEvent(new Event(BLOCKED)));
}

/** Sound on/off. Shows "Tap for sound" when the browser blocked the last hammer sound. */
export function SoundToggle() {
  const [on, setOn] = useState(true);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    setOn(soundOn());
    sounds(); // start loading the files
    const b = () => setBlocked(true);
    window.addEventListener(BLOCKED, b);
    return () => window.removeEventListener(BLOCKED, b);
  }, []);
  const label = !on ? "Sound off" : blocked ? "Tap for sound" : "Sound on";
  return (
    <button
      type="button"
      className={`sound-toggle ${on ? "on" : ""} ${on && blocked ? "blocked" : ""}`}
      aria-pressed={on}
      onClick={() => {
        if (on && blocked) {
          setBlocked(false); // this tap unlocks sound for the rest of the visit
          return;
        }
        localStorage.setItem(KEY, on ? "off" : "on");
        setOn(!on);
        setBlocked(false);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {on ? (
          <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        )}
      </svg>
      {label}
    </button>
  );
}

// ---------- event ----------
/**
 * The sold/unsold event to show, for ~4.5 s after the hammer falls (cleared early when the
 * next player opens). Plays the sound once. Never fires for events that happened before the
 * page loaded.
 */
export function useHammer(s: State | null): AuctionEvent | null {
  const seen = useRef<number | null>(null);
  const [ev, setEv] = useState<AuctionEvent | null>(null);
  const id = s?.lastEvent?.id;
  useEffect(() => {
    if (!s) return;
    const e = s.lastEvent;
    if (seen.current !== null && e && e.id !== seen.current) {
      if (e.type === "sold" || e.type === "unsold") {
        setEv(e);
        playHammer(e.type);
      } else if (e.type === "lot") setEv(null);
    }
    seen.current = e?.id ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (!ev) return;
    const t = setTimeout(() => setEv(null), 4500);
    return () => clearTimeout(t);
  }, [ev]);
  return ev;
}

// ---------- picture ----------
const BITS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  const r = 6 + (i % 3) * 2.5;
  return { "--dx": `${Math.cos(a) * r}rem`, "--dy": `${Math.sin(a) * r * 0.7 - 2}rem`, "--rot": `${i * 47}deg` } as React.CSSProperties;
});

/** Gavel swings down, strikes, shock ring; then SOLD (green) or UNSOLD (red). */
export function Hammer({ s, ev, mine }: { s: State; ev: AuctionEvent; mine?: string }) {
  const p = playerById(s, ev.playerId);
  const t = teamById(s, ev.team);
  if (!p) return null;
  const sold = ev.type === "sold";
  const yours = sold && mine && ev.team === mine;
  return (
    <div className={`hammer ${ev.type}`} role="status" aria-live="assertive">
      <div className="hammer-scene" aria-hidden="true">
        <svg viewBox="0 0 200 140" className="gavel">
          <g className="hit">
            <circle className="ring r1" cx="72" cy="117" r="18" />
            <circle className="ring r2" cx="72" cy="117" r="18" />
          </g>
          <rect className="block" x="30" y="116" width="84" height="14" rx="4" />
          {/* Handle points up-right to the pivot (178,35); the head sits across its end. */}
          <g className="arm">
            <line className="handle" x1="80" y1="83" x2="178" y2="35" />
            <g transform="rotate(-26 78 84)">
              <rect className="head" x="58" y="56" width="40" height="56" rx="7" />
              <rect className="band" x="58" y="64" width="40" height="6" />
              <rect className="band" x="58" y="98" width="40" height="6" />
            </g>
          </g>
        </svg>
        {sold && (
          <div className="bits">
            {BITS.map((v, i) => <i key={i} style={v} />)}
          </div>
        )}
      </div>
      <div className="hammer-word">
        <p className="big">{yours ? "Yours!" : sold ? "Sold" : "Unsold"}</p>
        <p className="sub">
          {p.name}
          {t && (
            <>
              {" → "}
              <span className="chip" style={teamVars(t.color)}>{t.short}</span>
              {" · "}
              {money(ev.price)}
            </>
          )}
        </p>
      </div>
    </div>
  );
}
