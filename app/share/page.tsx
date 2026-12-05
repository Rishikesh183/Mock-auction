import { redirect } from "next/navigation";
import ShareMaker from "@/components/ShareMaker";
import { isAdmin } from "@/lib/adminAuth";
import { currentMember } from "@/lib/teamAuth";

export const metadata = { title: "Share posts (admin) — IPL 2027 Mock Auction" };
export const dynamic = "force-dynamic";

// Team members make the post for their own team (/my/share). Only the admin can
// make one for any team here, e.g. for the stream.
export default async function Page() {
  if (await isAdmin()) return <ShareMaker />;
  redirect((await currentMember()) ? "/my/share" : "/login");
}
