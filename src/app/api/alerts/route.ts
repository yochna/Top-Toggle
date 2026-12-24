import { NextResponse } from "next/server";
import { z } from "zod";
import { deliverAlertsSoon } from "@/lib/push/worker";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const body = z.object({ portal: z.enum(["/app", "/pro", "/society", "/admin"]), path: z.string().startsWith("/").max(200) });

/**
 * What the open app asks for on a timer: unread alerts, newest first. Alerts
 * about the page being looked at are marked read. RLS limits it to the caller.
 */
export async function POST(req: Request) {
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const db = await createClient();
  if (!(await db.auth.getSession()).data.session) return NextResponse.json({ error: "signed out" }, { status: 401 });
  const { data, error, count } = await db.from("notifications").select("id, title, body, link, created_at", { count: "exact" })
    .is("read_at", null).like("link", `${p.data.portal}%`).order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "unavailable" }, { status: error.code?.startsWith("PGRST3") ? 401 : 503 });
  const here = data.filter((n) => n.link === p.data.path).map((n) => n.id);
  if (here.length) await db.from("notifications").update({ read_at: new Date().toISOString() }).in("id", here);
  // Also sends alerts raised by the database's own timer, such as a job nobody took.
  deliverAlertsSoon(60_000);
  return NextResponse.json({ unread: Math.max(0, (count ?? 0) - here.length), latest: data.slice(0, 5) });
}
