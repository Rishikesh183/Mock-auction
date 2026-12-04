import { adminConfigured, isAdmin, json } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ admin: await isAdmin(), configured: adminConfigured() });
}
