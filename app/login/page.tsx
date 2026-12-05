import { redirect } from "next/navigation";
import TeamLogin from "@/components/TeamLogin";
import { currentMember } from "@/lib/teamAuth";

export const metadata = { title: "Team login — IPL 2027 Mock Auction" };
export const dynamic = "force-dynamic";

export default async function Page() {
  if (await currentMember()) redirect("/my");
  return <TeamLogin />;
}
