import { redirect } from "next/navigation";
import ShareMaker from "@/components/ShareMaker";
import { currentMember } from "@/lib/teamAuth";

export const metadata = { title: "Share your squad — IPL 2027 Mock Auction" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await currentMember();
  if (!me) redirect("/login");
  return <ShareMaker lockedTeam={me.team} />;
}
