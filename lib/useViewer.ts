"use client";
import { useEffect, useState } from "react";

export interface Viewer {
  member: { id: string; name: string; team: string } | null;
  admin: boolean;
}
export interface RosterTeam {
  id: string;
  short: string;
  name: string;
  color: string;
  members: { id: string; name: string }[];
}
export type Roster = RosterTeam[];

/** Who is looking (team member / admin). null while loading. */
export function useViewer(): Viewer | null {
  const [v, setV] = useState<Viewer | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/me", { cache: "no-store" })
      .then((r) => r.json())
      .catch(() => ({ member: null, admin: false }))
      .then((x) => live && setV({ member: x.member ?? null, admin: !!x.admin }));
    return () => void (live = false);
  }, []);
  return v;
}

/** Teams with member names (public). `error` is set when team logins are not set up yet. */
export function useRoster(): { roster: Roster | null; error: string | null } {
  const [r, setR] = useState<{ roster: Roster | null; error: string | null }>({ roster: null, error: null });
  useEffect(() => {
    let live = true;
    fetch("/api/members")
      .then((x) => x.json())
      .then((x) => live && setR({ roster: x.teams ?? [], error: x.error ?? null }))
      .catch(() => live && setR({ roster: [], error: "Could not load teams. Check your connection." }));
    return () => void (live = false);
  }, []);
  return r;
}

export const memberNames = (roster: Roster | null, team: string) => roster?.find((t) => t.id === team)?.members.map((m) => m.name) ?? [];
