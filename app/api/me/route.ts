import { isAdmin, json } from "@/lib/adminAuth";
import { currentMember } from "@/lib/teamAuth";

export const dynamic = "force-dynamic";

/** Who is looking at the page: a team member, the admin, both or neither. */
export async function GET() {
  const [member, admin] = await Promise.all([currentMember(), isAdmin()]);
  return json({ member, admin });
}
