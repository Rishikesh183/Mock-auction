"use client";
import { useEffect, useRef, useState } from "react";
import { display } from "@/app/fonts";
import { teamById } from "@/lib/engine";
import { drawCard, FORMATS, type CardOptions, type Format, type Theme } from "@/lib/shareCard";
import { useAuction } from "@/lib/useAuction";
import { memberNames, useRoster } from "@/lib/useViewer";
import { Nav, SetupNotice, TopBar } from "./ui";

const FONT = display.style.fontFamily;

/** `lockedTeam`: a logged-in member makes the post for their own team only. Without it (admin) any team. */
export default function ShareMaker({ lockedTeam }: { lockedTeam?: string }) {
  const { state: s, status, error } = useAuction();
  const { roster } = useRoster();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [o, setO] = useState<CardOptions>({
    team: lockedTeam ?? "",
    format: "post",
    theme: "team",
    headline: "MY SQUAD",
    prices: true,
    stats: true,
    watermark: true,
    font: FONT,
  });
  const set = <K extends keyof CardOptions>(k: K, v: CardOptions[K]) => setO((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    // The canvas can only use a web font once it has loaded: load every weight the card draws with.
    void Promise.all(["600", "700", "800"].map((w) => document.fonts.load(`${w} 40px ${FONT}`)))
      .catch(() => {})
      .then(() => setFontsReady(true));
    setCanShare(!!navigator.canShare?.({ files: [new File([""], "x.png", { type: "image/png" })] }));
  }, []);

  // Pick the team from ?team=… once teams are known, else the first team.
  useEffect(() => {
    if (lockedTeam || !s?.teams.length || teamById(s, o.team)) return;
    const wanted = new URLSearchParams(location.search).get("team");
    set("team", wanted && teamById(s, wanted) ? wanted : s.teams[0].id);
  }, [s, o.team]);

  const members = memberNames(roster, o.team);
  const membersKey = members.join("|");
  useEffect(() => {
    if (s && canvas.current) drawCard(canvas.current, s, { ...o, members });
  }, [s, o, fontsReady, membersKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (s) document.title = `Share your squad — ${s.settings.title}`;
  }, [s?.settings.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = () => `${(teamById(s!, o.team)?.short ?? "team").toLowerCase()}-squad.png`;
  const toBlob = () => new Promise<Blob>((ok, no) => canvas.current!.toBlob((b) => (b ? ok(b) : no(new Error("Could not create image"))), "image/png"));

  async function download() {
    const url = URL.createObjectURL(await toBlob());
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  async function share() {
    const file = new File([await toBlob()], fileName(), { type: "image/png" });
    try {
      await navigator.share({ files: [file], title: teamById(s!, o.team)?.name });
    } catch (e) {
      if ((e as Error).name !== "AbortError") await download();
    }
  }

  return (
    <>
      <TopBar title={s?.settings.title} subtitle={lockedTeam ? "My share post" : "Share posts (admin)"} phase={s?.phase} status={status}>
        <Nav active={lockedTeam ? "/my" : "/share"} />
      </TopBar>
      {!s ? (
        <SetupNotice status={status} error={error} />
      ) : (
        <main className="share">
          <section className="panel controls" aria-labelledby="share-title">
            <h2 id="share-title">{lockedTeam ? "Your squad post" : "Squad post for any team"}</h2>
            {lockedTeam ? (
              <p className="locked-team">{teamById(s, o.team)?.name ?? "Your team is not in this auction"}</p>
            ) : (
            <label>
              Team
              <select value={o.team} onChange={(e) => {
                set("team", e.target.value);
                history.replaceState(null, "", `?team=${encodeURIComponent(e.target.value)}`);
              }}>
                {s.teams.map((t) => <option key={t.id} value={t.id}>{t.short} — {t.name}</option>)}
              </select>
            </label>
            )}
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
            <label>
              Headline
              <input type="text" maxLength={30} value={o.headline} onChange={(e) => set("headline", e.target.value)} />
            </label>
            <label className="check"><input type="checkbox" checked={o.prices} onChange={(e) => set("prices", e.target.checked)} />Show prices</label>
            <label className="check"><input type="checkbox" checked={o.stats} onChange={(e) => set("stats", e.target.checked)} />Show purse stats</label>
            <label className="check"><input type="checkbox" checked={o.watermark} onChange={(e) => set("watermark", e.target.checked)} />Show watermark</label>
            <div className="toolbar">
              <button type="button" className="btn primary lg" onClick={download}>Download PNG</button>
              {canShare && <button type="button" className="btn lg" onClick={share}>Share…</button>}
            </div>
            <p className="muted small">The preview updates live while the auction runs.</p>
          </section>
          <section className="preview" aria-label="Preview">
            <canvas ref={canvas} width={1080} height={1350} role="img" aria-label={`Squad post preview for ${teamById(s, o.team)?.name ?? "team"}`} />
          </section>
        </main>
      )}
    </>
  );
}
