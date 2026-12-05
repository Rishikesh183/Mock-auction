"use client";
import { useEffect, useRef, useState } from "react";
import { display } from "@/app/fonts";
import { CREW_MAX, CREW_NAME_MAX, crewOf, teamById, type State } from "@/lib/engine";
import { cardBlob, CREDIT, drawCard, FORMATS, type CardOptions, type CrewAt, type Format, type Theme } from "@/lib/shareCard";
import { useAuction } from "@/lib/useAuction";
import { memberNames, useRoster } from "@/lib/useViewer";
import { downloadAllCards, saveFile } from "@/lib/shareAll";
import { Nav, SetupNotice, TopBar } from "./ui";

const FONT = display.style.fontFamily;
const CREW_LABELS = ["Captain", "Player 2", "Player 3", "Player 4"];

const isMobile = () => matchMedia("(pointer: coarse)").matches;

/** `lockedTeam`: a logged-in member makes the post for their own team only. Without it (admin) any team. */
export default function ShareMaker({ lockedTeam }: { lockedTeam?: string }) {
  const { state: s, status, error } = useAuction();
  const { roster } = useRoster();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [o, setO] = useState<CardOptions>({
    team: lockedTeam ?? "",
    format: "post",
    theme: "team",
    headline: "MY SQUAD",
    prices: true,
    stats: true,
    credit: true,
    crewAt: "top",
    font: FONT,
  });
  const set = <K extends keyof CardOptions>(k: K, v: CardOptions[K]) => setO((x) => ({ ...x, [k]: v }));

  // Crew names: start from what the team saved (or its member logins); editing is local until saved.
  const team = s ? teamById(s, o.team) : undefined;
  const savedCrew = team ? (crewOf(team).length ? crewOf(team) : memberNames(roster, team.id)) : [];
  const savedKey = `${o.team}|${savedCrew.join("|")}`;
  const [crew, setCrew] = useState<string[]>(["", "", "", ""]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (dirty) return;
    setCrew(Array.from({ length: CREW_MAX }, (_, i) => savedCrew[i] ?? ""));
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const crewList = crew.map((x) => x.trim()).filter(Boolean);

  useEffect(() => {
    // The canvas can only use a web font once it has loaded: load every weight the card draws with.
    void Promise.all(["600", "700", "800"].map((w) => document.fonts.load(`${w} 40px ${FONT}`)))
      .catch(() => {})
      .then(() => setFontsReady(true));
    setCanShareFiles(!!navigator.canShare?.({ files: [new File([""], "x.png", { type: "image/png" })] }));
  }, []);

  // Pick the team from ?team=… once teams are known, else the first team.
  useEffect(() => {
    if (lockedTeam || !s?.teams.length || teamById(s, o.team)) return;
    const wanted = new URLSearchParams(location.search).get("team");
    set("team", wanted && teamById(s, wanted) ? wanted : s.teams[0].id);
  }, [s, o.team]); // eslint-disable-line react-hooks/exhaustive-deps

  const crewKey = crewList.join("|");
  const options = (over: Partial<CardOptions> = {}): CardOptions => ({ ...o, crew: crewList, ...over });
  useEffect(() => {
    if (s && canvas.current) drawCard(canvas.current, s, options());
  }, [s, o, fontsReady, crewKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (s) document.title = `Share your squad — ${s.settings.title}`;
  }, [s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s)
    return (
      <>
        <TopBar title={undefined} subtitle={lockedTeam ? "My share post" : "Share posts (admin)"} status={status}>
          <Nav active={lockedTeam ? "/my" : "/share"} />
        </TopBar>
        <SetupNotice status={status} error={error} />
      </>
    );

  const short = (team?.short ?? "team").toLowerCase();
  const fileName = (fmt: Format = o.format) => `${short}-squad${fmt === "post" ? "" : `-${fmt}`}.png`;
  const shareText = () =>
    [`${team?.name ?? "Our"} squad — ${s.settings.title}.`, o.credit ? `${CREDIT}.` : "", `${location.origin}/teams/${encodeURIComponent(o.team)}`]
      .filter(Boolean)
      .join(" ");

  async function work(label: string, f: () => Promise<void>) {
    setBusy(label);
    setNote("");
    try {
      await f();
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote(`Could not share: ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  }
  /** Phone: the system share sheet with the image attached (pick the app there). */
  async function shareImage(fmt: Format) {
    const file = new File([await cardBlob(s!, options({ format: fmt }))], fileName(fmt), { type: "image/png" });
    await navigator.share({ files: [file], text: shareText() });
  }

  const platforms: { id: string; label: string; run: () => Promise<void> }[] = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      run: async () => {
        if (canShareFiles && isMobile()) return shareImage(o.format);
        saveFile(await cardBlob(s, options()), fileName());
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText())}`, "_blank", "noopener");
        setNote("Image downloaded. WhatsApp opened with the message: attach the image there.");
      },
    },
    {
      id: "instagram",
      label: "Instagram",
      run: async () => {
        // Stories are 9:16; the same image also works in a DM.
        if (canShareFiles && isMobile()) return shareImage("story");
        saveFile(await cardBlob(s, options({ format: "story" })), fileName("story"));
        setNote("Story-size image downloaded. Instagram only posts from the phone app: send it to your phone, then add it to your Story or a DM.");
      },
    },
    {
      id: "x",
      label: "X (Twitter)",
      run: async () => {
        if (canShareFiles && isMobile()) return shareImage(o.format);
        saveFile(await cardBlob(s, options()), fileName());
        window.open(`https://x.com/intent/post?text=${encodeURIComponent(shareText())}`, "_blank", "noopener");
        setNote("Image downloaded. X opened with the text: attach the image to the post.");
      },
    },
  ];

  async function saveCrew() {
    const names = crew.map((x) => x.trim());
    const res = lockedTeam
      ? await fetch("/api/team/crew", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names }) })
      : await fetch("/api/admin/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: { type: "team.crew", id: o.team, names } }),
        });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? "Could not save.");
    setDirty(false);
    setNote(`Saved. Everyone on ${team?.short ?? "the team"} now sees these names.`);
  }

  async function downloadAll(state: State) {
    const n = await downloadAllCards(state, o, (id) => memberNames(roster, id));
    setNote(`Downloaded ${n} team cards in one ZIP (current size, style and options).`);
  }

  return (
    <>
      <TopBar title={s.settings.title} subtitle={lockedTeam ? "My share post" : "Share posts (admin)"} phase={s.phase} status={status}>
        <Nav active={lockedTeam ? "/my" : "/share"} />
      </TopBar>
      <main className="share">
        <section className="panel controls" aria-labelledby="share-title">
          <h2 id="share-title">{lockedTeam ? "Your squad post" : "Squad post for any team"}</h2>
          {lockedTeam ? (
            <p className="locked-team">{team?.name ?? "Your team is not in this auction"}</p>
          ) : (
            <label>
              Team
              <select
                value={o.team}
                onChange={(e) => {
                  setDirty(false);
                  set("team", e.target.value);
                  history.replaceState(null, "", `?team=${encodeURIComponent(e.target.value)}`);
                }}
              >
                {s.teams.map((t) => <option key={t.id} value={t.id}>{t.short} — {t.name}</option>)}
              </select>
            </label>
          )}

          <fieldset className="crew">
            <legend>Team names on the post</legend>
            <p className="muted small">Shows as “TEAM {team?.short ?? "CSK"} — Captain (C), …”. Save so the whole team gets the same names.</p>
            <div className="crew-grid">
              {crew.map((v, i) => (
                <label key={i}>
                  {CREW_LABELS[i]}
                  <input
                    type="text"
                    value={v}
                    maxLength={CREW_NAME_MAX}
                    autoComplete="off"
                    placeholder={i === 0 ? "Captain's name" : "Name"}
                    onChange={(e) => {
                      const next = [...crew];
                      next[i] = e.target.value.replace(/,/g, "");
                      setCrew(next);
                      setDirty(true);
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="seg" role="radiogroup" aria-label="Where the names go">
              {(["top", "bottom", "off"] as CrewAt[]).map((v) => (
                <label key={v}>
                  <input type="radio" name="crewAt" value={v} checked={o.crewAt === v} onChange={() => set("crewAt", v)} />
                  {v === "top" ? "Top" : v === "bottom" ? "Bottom" : "Hide"}
                </label>
              ))}
            </div>
            <button type="button" className="btn sm" disabled={!dirty || !!busy} onClick={() => work("save", saveCrew)}>
              {busy === "save" ? "Saving…" : dirty ? "Save names for the team" : "Names saved"}
            </button>
          </fieldset>

          <div className="two">
            <label>
              Size
              <select value={o.format} onChange={(e) => set("format", e.target.value as Format)}>
                {Object.entries(FORMATS).map(([k, [, , label]]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <label>
              Style
              <select value={o.theme} onChange={(e) => set("theme", e.target.value as Theme)}>
                <option value="team">Team colours</option>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </label>
          </div>
          <label>
            Headline
            <input type="text" maxLength={30} value={o.headline} onChange={(e) => set("headline", e.target.value)} />
          </label>
          <label className="check"><input type="checkbox" checked={o.prices} onChange={(e) => set("prices", e.target.checked)} />Show prices</label>
          <label className="check"><input type="checkbox" checked={o.stats} onChange={(e) => set("stats", e.target.checked)} />Show purse stats</label>
          <label className="check"><input type="checkbox" checked={o.credit} onChange={(e) => set("credit", e.target.checked)} />Show “{CREDIT}”</label>

          <div className="share-row" aria-label="Share">
            <button type="button" className="btn primary" disabled={!!busy} onClick={() => work("download", async () => saveFile(await cardBlob(s, options()), fileName()))}>
              Download PNG
            </button>
            {platforms.map((p) => (
              <button key={p.id} type="button" className={`btn plat ${p.id}`} disabled={!!busy} onClick={() => work(p.id, p.run)}>
                {busy === p.id ? "…" : p.label}
              </button>
            ))}
            {canShareFiles && (
              <button type="button" className="btn" disabled={!!busy} onClick={() => work("more", () => shareImage(o.format))}>
                More…
              </button>
            )}
          </div>
          {!lockedTeam && (
            <button type="button" className="btn" disabled={!!busy} onClick={() => work("all", () => downloadAll(s))}>
              {busy === "all" ? "Making cards…" : `Download all ${s.teams.length} team cards (ZIP)`}
            </button>
          )}
          <p className="muted small" role="status">{note || "The preview updates live while the auction runs."}</p>
        </section>
        <section className="preview" aria-label="Preview">
          <canvas ref={canvas} width={1080} height={1350} role="img" aria-label={`Squad post preview for ${team?.name ?? "team"}`} />
        </section>
      </main>
    </>
  );
}
