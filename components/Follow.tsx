"use client";
// "Follow Cricmawa" card + footer, ported from the 300par site (components/Follow/*).
// One card is mounted in the root layout; anything opens it with OPEN_EVENT. PROMPT_EVENT opens it
// once ever (the Live page fires it when a viewer watches the auction finish).
// Pages that fill the screen (Live) show a "Follow us" button in their own header row instead of
// the footer; admin pages show neither.
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ICONS, type IconName } from "@/lib/icons";
import { LINKTREE_URL, SOCIAL_LINKS } from "@/lib/socialLinks";

const SEEN_KEY = "mock:followCardSeen";
export const OPEN_EVENT = "mock:open-follow";
export const PROMPT_EVENT = "mock:follow-prompt";
const LOGO = "/images/cricmawa_logo.png";

const NO_FOOTER = ["/", "/admin", "/share"];
const hidden = (path: string, routes: string[]) => routes.some((r) => path === r || (r !== "/" && path.startsWith(`${r}/`)));

function hasSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // storage blocked: never auto-open (it would repeat on every visit)
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {}
}

export function Icon({ name, className }: { name: IconName; className?: string }) {
  const i = ICONS[name];
  return (
    <svg className={className} viewBox={i.viewBox} aria-hidden="true" focusable="false">
      <path fill="currentColor" d={i.d} />
    </svg>
  );
}

export const openFollow = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** The round logo + "Follow us" pill (footer and the Live page header row). */
export function FollowButton() {
  return (
    <button type="button" className="follow-pill" onClick={openFollow}>
      <img src={LOGO} alt="" width={28} height={28} />
      <span>Follow us</span>
    </button>
  );
}

function SocialChips() {
  return (
    <div className="social-chips">
      {SOCIAL_LINKS.map((l) => (
        <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={l.label} title={l.label} style={{ background: l.bg }}>
          <Icon name={l.icon} />
        </a>
      ))}
    </div>
  );
}

function Card({ open, afterGame, onClose }: { open: boolean; afterGame: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d || "closedBy" in HTMLDialogElement.prototype) return;
    // Light-dismiss fallback where closedby="any" is not supported (Safari): a click on the backdrop
    // targets the dialog itself, outside its box.
    const onClick = (e: MouseEvent) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    };
    d.addEventListener("click", onClick);
    return () => d.removeEventListener("click", onClick);
  }, []);
  return (
    <dialog ref={ref} className="follow-card" aria-labelledby="follow-h" {...({ closedby: "any" } as object)} onClose={onClose}>
      <button type="button" className="follow-x" aria-label="Close" onClick={() => ref.current?.close()}>
        <Icon name="close" />
      </button>
      <div className="follow-body">
        <img className="follow-logo" src={LOGO} alt="Cricmawa" width={96} height={96} />
        <h2 id="follow-h">{afterGame ? "Loved this auction?" : "Follow Cricmawa"}</h2>
        <p className="follow-lead">
          For more cricket updates and content, follow <b>Cricmawa</b>.
        </p>
        <ul className="follow-links">
          {SOCIAL_LINKS.map((l) => (
            <li key={l.key}>
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                <span className="chip" style={{ background: l.bg }}>
                  <Icon name={l.icon} />
                </span>
                <span className="txt">
                  <span className="lbl">{l.label}</span>
                  <span className="hint">{l.hint}</span>
                </span>
                <Icon name="external" className="ext" />
              </a>
            </li>
          ))}
        </ul>
        <a className="follow-tree" href={LINKTREE_URL} target="_blank" rel="noopener noreferrer">
          All links on Linktree
        </a>
        <button type="button" className="follow-later" onClick={() => ref.current?.close()}>
          Maybe later
        </button>
      </div>
    </dialog>
  );
}

/** Mounted once in the root layout: owns the card and renders the footer where it belongs. */
export default function Follow() {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [afterGame, setAfterGame] = useState(false);

  const show = useCallback((fromGame = false) => {
    markSeen();
    setAfterGame(fromGame);
    setOpen(true);
  }, []);

  useEffect(() => {
    const onOpen = () => show(false);
    const onPrompt = () => {
      if (!hasSeen()) show(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    window.addEventListener(PROMPT_EVENT, onPrompt);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen);
      window.removeEventListener(PROMPT_EVENT, onPrompt);
    };
  }, [show]);

  return (
    <>
      {!hidden(path, NO_FOOTER) && (
        <footer className="site-footer">
          <p>IPL 2027 Mock Auction · made by fans, for fans · Cricmawa</p>
          <div className="site-footer-acts">
            <FollowButton />
            <SocialChips />
          </div>
        </footer>
      )}
      <Card open={open} afterGame={afterGame} onClose={() => setOpen(false)} />
    </>
  );
}
