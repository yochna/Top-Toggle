import { NextResponse } from "next/server";
import { deliverAlertsSoon, isOurDatabase } from "@/lib/push/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The database calls this within a minute when an alert is waiting, so phone
 * alerts and emails go out even when nobody has the site open. The alerts
 * themselves are never in the request.
 */
export async function POST(req: Request) {
  if (!(await isOurDatabase(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  deliverAlertsSoon();
  return new NextResponse(null, { status: 202 });
}
