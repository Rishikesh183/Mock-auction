"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Phase, Player, Team } from "@/lib/engine";
import { onColor, PHASE_LABEL } from "@/lib/format";
import type { LiveStatus } from "@/lib/useAuction";

/** Team colour + readable text colour as CSS variables (--c, --on-c). */
export const teamVars = (color: string) => ({ "--c": color, "--on-c": onColor(color) }) as React.CSSProperties;

export function TeamBadge({ team, size = "" }: { team: Pick<Team, "short" | "name" | "color">; size?: string }) {
  return (
    <span className={`badge ${size}`} style={{ background: team.color, color: onColor(team.color) }} title={team.name}>
      {team.short}
    </span>
  );
}

export function PlayerTags({ p }: { p: Partial<Player> & { overseas: boolean; keeper: boolean } }) {
  if (!p.overseas && !p.keeper && !p.role) return null;
  return (
    <span className="tags">
      {p.overseas && <span className="tag os" title="Overseas">OS</span>}
      {p.keeper && <span className="tag wk" title="Wicketkeeper">WK</span>}
      {p.role && <span className="tag">{p.role}</span>}
    </span>
  );
}

export function ConnPill({ status }: { status: LiveStatus }) {
  const label = { connecting: "Connecting…", live: "Live sync", polling: "Updates every 4 s", reconnecting: "Reconnecting…", unconfigured: "Not configured", error: "Error" }[status];
  const cls = status === "live" || status === "polling" ? "ok" : status === "connecting" ? "" : "bad";
  return <span className={`conn ${cls}`} role="status">{label}</span>;
}

export function PhasePill({ phase }: { phase: Phase }) {
  return <span className={`phase-pill ${phase}`}>{PHASE_LABEL[phase]}</span>;
}

function Logo() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#f6c652" />
      <g fill="#1d1503">
        <rect x="14" y="13" width="26" height="12" rx="3" transform="rotate(-35 27 19)" />
        <rect x="25" y="20" width="6" height="30" rx="3" transform="rotate(-35 28 35)" />
        <rect x="12" y="48" width="40" height="6" rx="3" />
      </g>
    </svg>
  );
}

const LINKS = [["/", "Live"], ["/teams", "Teams"], ["/my", "My team"]] as const;

export function Nav({ active }: { active: string }) {
  return (
    <nav className="nav" aria-label="Pages">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={href === active ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

/** Label + big number, used in stat strips. */
export function Stat({ label, value, sub, big }: { label: string; value: ReactNode; sub?: ReactNode; big?: boolean }) {
  return (
    <div className={big ? "stat big" : "stat"}>
      <dt>{label}</dt>
      <dd>
        <b className="num">{value}</b>
        {sub && <span>{sub}</span>}
      </dd>
    </div>
  );
}

/** Page header shared by every page. */
export function TopBar({ title, subtitle, phase, status, children }: { title?: string; subtitle?: string; phase?: Phase; status?: LiveStatus; children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link href="/" className="brand">
        <Logo />
        <span>
          <b>{title ?? "Mock Auction"}</b>
          {subtitle && <span>{subtitle}</span>}
        </span>
      </Link>
      {phase && <PhasePill phase={phase} />}
      {children}
      {status && <ConnPill status={status} />}
    </header>
  );
}

/** Shown when Supabase is not configured or the database cannot be read. */
export function SetupNotice({ status, error }: { status: LiveStatus; error: string | null }) {
  if (status === "unconfigured")
    return (
      <div className="panel notice">
        <h1 className="display">Supabase is not connected</h1>
        <p className="muted">Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>.env.local</code> (see <code>.env.example</code>), then restart.</p>
      </div>
    );
  if (error)
    return (
      <div className="panel notice" role="alert">
        <h1 className="display">Can&apos;t load the auction</h1>
        <p className="muted">{error}</p>
      </div>
    );
  return <p className="empty" role="status">Loading the auction…</p>;
}
