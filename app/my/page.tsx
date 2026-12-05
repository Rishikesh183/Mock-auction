import { redirect } from "next/navigation";
import MyTeam from "@/components/MyTeam";
import { currentMember } from "@/lib/teamAuth";

export const metadata = { title: "My team — IPL 2027 Mock Auction" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await currentMember();
  if (!me) redirect("/login");
  return <MyTeam me={me} />;
}
