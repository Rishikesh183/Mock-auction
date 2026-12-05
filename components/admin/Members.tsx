"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Team } from "@/lib/engine";
import { TeamBadge } from "../ui";
import { useAdmin } from "./context";

const MAX = 4;
interface Member {
  id: string;
  team: string;
  name: string;
  locked: boolean;
}

/** Copy button with a status bubble that is both the visible and the announced feedback. */
export function CopyButton({ text, label, children }: { text: string; label: string; children: string }) {
  const [msg, setMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <span className="copy">
      <button
        type="button"
        className="btn sm"
        aria-label={label}
        data-copied={msg === "Copied" ? "" : undefined}
        onClick={async () => {
          clearTimeout(timer.current);
          setMsg("");
          let ok = true;
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            ok = false;
          }
          requestAnimationFrame(() => setMsg(ok ? "Copied" : "Copy failed: select and copy by hand"));
          timer.current = setTimeout(() => setMsg(""), 2000);
        }}
      >
        {children}
      </button>
      <span className="tip" role="status">{msg}</span>
    </span>
  );
}

function Credentials({ team, name, pin, link, title }: { team: Team; name: string; pin: string; link: string; title: string }) {
  const message = `Hi ${name}! Your ${team.short} login for ${title}:\n\nOne tap: ${link}\n\nOr open ${location.origin}/login, pick ${team.short} → ${name} and enter PIN ${pin}.`;
  return (
    <div className="creds">
      <p className="muted">Send these to {name} now. They are shown only once: if they get lost, use “New PIN” to make new ones.</p>
      <dl>
        <div>
          <dt>PIN</dt>
          <dd><code className="pin-show">{pin}</code></dd>
        </div>
        <div>
          <dt>Invite link</dt>
          <dd><code className="link-show">{link}</code></dd>
        </div>
      </dl>
      <div className="toolbar">
        <CopyButton text={message} label={`Copy login message for ${name}`}>Copy WhatsApp message</CopyButton>
        <CopyButton text={link} label={`Copy invite link for ${name}`}>Copy link</CopyButton>
        <CopyButton text={pin} label={`Copy PIN for ${name}`}>Copy PIN</CopyButton>
      </div>
    </div>
  );
}

export function MembersPanel() {
  const { s, confirm, form, toast } = useAdmin();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [accounts, setAccounts] = useState<{ team: string; username: string }[]>([]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/members", { cache: "no-store" });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) return setProblem(body.error ?? "Could not load team logins.");
    setProblem("");
    setMembers(body.members);
    setAccounts(body.accounts ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  async function call(body: object) {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(out.error ?? "Request failed.");
        return null;
      }
      return out;
    } catch {
      toast("Network error. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function show(out: { member: { name: string; team: string }; pin: string; token: string }) {
    const team = s.teams.find((t) => t.id === out.member.team)!;
    await load();
    await form(
      `${team.short} login for ${out.member.name}`,
      <Credentials team={team} name={out.member.name} pin={out.pin} link={`${location.origin}/login#k=${out.token}`} title={s.settings.title} />,
      "Done",
    );
  }

  return (
    <section className="panel members" aria-labelledby="members-title">
      <div className="section-head">
        <div>
          <h2 id="members-title">Team logins</h2>
          <p className="muted small">
            Each team has one shared username and password from the environment (<code>npm run team-logins</code> makes them). Optionally add up to {MAX} people per team with their own PIN and invite link.
          </p>
        </div>
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!members && !problem && <p className="muted">Loading…</p>}
      {members && (
        <ul className="member-teams">
          {s.teams.map((team) => {
            const list = members.filter((m) => m.team === team.id);
            return (
              <li key={team.id}>
                <TeamBadge team={team} />
                <p className={`account ${accounts.some((a) => a.team === team.id) ? "" : "missing"}`}>
                  {(() => {
                    const a = accounts.find((x) => x.team === team.id);
                    return a ? <>Team account <code>{a.username}</code></> : "No team account in env";
                  })()}
                </p>
                <ul className="member-list">
                  {list.map((m) => (
                    <li key={m.id}>
                      <span className="mname">{m.name}</span>
                      {m.locked && <span className="tag warn" title="5 wrong PINs: locked for 15 minutes. New PIN unlocks.">Locked</span>}
                      <button
                        type="button"
                        className="btn sm ghost"
                        disabled={busy}
                        onClick={async () => {
                          if (!(await confirm(`New PIN for ${m.name}?`, "Makes a new PIN and invite link. The old ones stop working and they are logged out everywhere.", "Make new PIN"))) return;
                          const out = await call({ op: "reset", id: m.id });
                          if (out) await show(out);
                        }}
                      >
                        New PIN
                      </button>
                      <button
                        type="button"
                        className="btn sm ghost"
                        disabled={busy}
                        onClick={async () => {
                          if (!(await confirm(`Remove ${m.name}?`, `They lose access to ${team.short}'s page.`, "Remove"))) return;
                          const out = await call({ op: "remove", id: m.id });
                          if (out) {
                            setMembers(out.members);
                            setAccounts(out.accounts ?? []);
                          }
                        }}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                  {list.length < MAX ? (
                    <li>
                      <form
                        className="add-member"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const f = e.currentTarget;
                          const name = String(new FormData(f).get("name") ?? "").trim();
                          if (!name) return;
                          const out = await call({ op: "add", team: team.id, name });
                          if (out) {
                            f.reset();
                            await show(out);
                          }
                        }}
                      >
                        <label className="sr-only" htmlFor={`add-${team.id}`}>New member for {team.name}</label>
                        <input id={`add-${team.id}`} name="name" type="text" maxLength={30} required placeholder="Name" autoComplete="off" />
                        <button className="btn sm" disabled={busy}>Add</button>
                      </form>
                    </li>
                  ) : (
                    <li className="muted small">Full ({MAX}/{MAX})</li>
                  )}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
