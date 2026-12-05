// "Download all team cards": one ZIP with every team's squad post.
import { crewOf, type State } from "./engine";
import { cardBlob, type CardOptions } from "./shareCard";
import { zip } from "./zip";

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Draws every team's card with the same options and downloads them as one ZIP. Returns the count. */
export async function downloadAllCards(state: State, o: Omit<CardOptions, "team" | "crew">, extraNames: (teamId: string) => string[] = () => []) {
  if (o.font) await Promise.all(["600", "700", "800"].map((w) => document.fonts.load(`${w} 40px ${o.font}`))).catch(() => {});
  const files = [];
  for (const t of state.teams) {
    const crew = crewOf(t).length ? crewOf(t) : extraNames(t.id);
    const blob = await cardBlob(state, { ...o, team: t.id, crew });
    files.push({ name: `${t.short.toLowerCase()}-squad.png`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const base = state.settings.title.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "auction";
  saveFile(new Blob([zip(files)], { type: "application/zip" }), `${base}-all-teams.zip`);
  return files.length;
}
