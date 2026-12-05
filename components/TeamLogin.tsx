"use client";
import { useEffect, useId, useState } from "react";
import { onColor } from "@/lib/format";
import { useRoster } from "@/lib/useViewer";
import { Nav, TopBar } from "./ui";

async function post(body: unknown): Promise<string | null> {
  try {
    const res = await fetch("/api/team/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    return (await res.json().catch(() => ({}))).error ?? "Login failed.";
  } catch {
    return "Network error. Check your connection and try again.";
  }
}

export default function TeamLogin() {
  const { roster, error: rosterError } = useRoster();
  const [team, setTeam] = useState("");
  const [member, setMember] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [viaLink, setViaLink] = useState(false);
  const [mode, setMode] = useState<"account" | "pin">("account");
  const [showPw, setShowPw] = useState(false);
  const id = useId();

  // Invite link: /login#k=<token>. The token stays in the fragment, so it never reaches server logs.
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get("k");
    if (!token) return;
    history.replaceState(null, "", location.pathname);
    setViaLink(true);
    setBusy(true);
    void post({ token }).then((e) => {
      if (!e) return location.assign("/my");
      setErr(e);
      setBusy(false);
      setViaLink(false);
    });
  }, []);

  const t = roster?.find((x) => x.id === team);
  const m = t?.members.find((x) => x.id === member);

  return (
    <>
      <TopBar title="IPL 2027 Mock Auction" subtitle="Team login">
        <Nav active="/my" />
      </TopBar>
      <main className="auth">
        <form
          className="auth-card"
          aria-labelledby={`${id}-h`}
          aria-busy={busy}
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setBusy(true);
            setErr("");
            const e2 =
              mode === "account"
                ? await post({ username: String(f.get("username") ?? ""), password: String(f.get("password") ?? "") })
                : await post({ member, pin: String(f.get("pin") ?? "") });
            if (!e2) return location.assign("/my");
            setErr(e2);
            setBusy(false);
          }}
        >
          <h1 id={`${id}-h`}>Team login</h1>
          <p className="muted">See your squad, purse and buys live, and make your team&apos;s share post. Use your team&apos;s username and password, or your own PIN from the admin.</p>

          {viaLink ? (
            <p role="status" className="auth-status">Logging you in…</p>
          ) : mode === "account" ? (
            <>
              <label htmlFor={`${id}-user`}>Team username</label>
              <input
                id={`${id}-user`}
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                maxLength={60}
                enterKeyHint="next"
                autoFocus
              />
              <label htmlFor={`${id}-pw`}>Password</label>
              <input
                id={`${id}-pw`}
                name="password"
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                maxLength={200}
                enterKeyHint="done"
                aria-describedby={`${id}-err`}
              />
              <label className="check small">
                <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} />
                Show password
              </label>
            </>
          ) : (
            <>
              <label htmlFor={`${id}-team`}>Team</label>
              <select
                id={`${id}-team`}
                name="team"
                required
                value={team}
                disabled={!roster?.length}
                onChange={(e) => {
                  setTeam(e.target.value);
                  setMember("");
                  setErr("");
                }}
              >
                <option value="" disabled>{roster ? "Choose your team" : "Loading teams…"}</option>
                {roster?.map((x) => <option key={x.id} value={x.id}>{x.short} — {x.name}</option>)}
              </select>

              {t && (
                <fieldset className="who-pick" style={{ "--c": t.color, "--on-c": onColor(t.color) } as React.CSSProperties}>
                  <legend>Who are you?</legend>
                  {t.members.length ? (
                    <div className="who-list">
                      {t.members.map((x) => (
                        <label key={x.id} className="who-opt">
                          <input type="radio" name="member" value={x.id} required checked={member === x.id} onChange={() => setMember(x.id)} />
                          <span>{x.name}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="muted small">No logins for {t.short} yet. Ask the admin to add you.</p>
                  )}
                </fieldset>
              )}

              {m && (
                <>
                  {/* Lets the browser's password manager remember the PIN for this person. */}
                  <input type="text" name="username" autoComplete="username" value={`${t!.short} · ${m.name}`} readOnly hidden />
                  <label htmlFor={`${id}-pin`}>6-digit PIN</label>
                  <input
                    id={`${id}-pin`}
                    className="pin"
                    name="pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    pattern="\d{6}"
                    minLength={6}
                    maxLength={6}
                    required
                    enterKeyHint="done"
                    autoFocus
                    aria-describedby={`${id}-err`}
                  />
                </>
              )}
            </>
          )}

          <p id={`${id}-err`} className="problem" role="alert">{err || (mode === "pin" ? rosterError : "")}</p>
          {!viaLink && (
            <>
              <button className="btn primary lg" disabled={busy || (mode === "pin" && !m)}>{busy ? "Checking…" : "Log in"}</button>
              <button
                type="button"
                className="linkish switch-mode"
                onClick={() => {
                  setMode(mode === "account" ? "pin" : "account");
                  setErr("");
                }}
              >
                {mode === "account" ? "Have your own PIN? Log in with PIN" : "Log in with the team username and password"}
              </button>
            </>
          )}
        </form>
      </main>
    </>
  );
}
