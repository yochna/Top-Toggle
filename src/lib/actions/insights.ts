"use server";

import { requireStaff } from "@/lib/auth/context";
import { getInsights } from "@/lib/admin";
import { geminiConfigured, summariseFindings } from "@/lib/help/gemini";
import { buildInsights } from "@/lib/insights";
import { rateLimit } from "@/lib/rate-limit";
import { resolveRange } from "@/lib/report-range";

/** Money lines stay here: the AI's free plan may be read by its provider. */
export async function explainInsights(from: string, to: string): Promise<{ ok: boolean; text: string }> {
  const ctx = await requireStaff("reports.view");
  if (!geminiConfigured()) return { ok: false, text: "AI isn't set up." };
  if (!(await rateLimit(`insights-ai:${ctx.userId}`, 20, 24 * 60 * 60_000))) return { ok: false, text: "That's the limit for today. The findings above are complete without it." };
  const r = resolveRange({ from: String(from), to: String(to) });
  const d = await getInsights(r.from, r.to);
  const lines = buildInsights(d).map((i) => [i.title, i.why, i.suggestion].filter(Boolean).join(" ")).filter((l) => !l.includes("₹"));
  if (!lines.length) return { ok: false, text: "There is nothing to summarise yet." };
  const text = await summariseFindings(`${d.bookings} bookings in ${d.days} days.\n${lines.map((l) => `- ${l}`).join("\n")}`);
  return text ? { ok: true, text } : { ok: false, text: "The AI had no reliable answer. The findings above are complete without it." };
}
