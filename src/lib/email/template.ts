/** Plain, dependency-free email rendering for notification emails. */

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

export type NotificationEmail = { title: string; body: string; link: string | null; businessName: string | null; toName: string | null };

/** Builds subject/html/text. Links are made absolute against appUrl and only for app paths. */
export function renderNotificationEmail(n: NotificationEmail, appUrl: string) {
  const base = appUrl.replace(/\/$/, "");
  const href = n.link && n.link.startsWith("/") && !n.link.startsWith("//") ? `${base}${n.link}` : null;
  const from = n.businessName ? `${n.businessName} · Tap & Toggle` : "Tap & Toggle";
  const greeting = n.toName ? `Hello ${n.toName.split(" ")[0]},` : "Hello,";
  const subject = n.title.slice(0, 150);
  const html = `<!doctype html><html><body style="margin:0;background:#F7F9F7;font-family:Inter,Arial,sans-serif;color:#202B29">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #E3E8E4;border-radius:16px">
<tr><td style="padding:24px 28px 8px;font-size:13px;color:#718078">${escapeHtml(from)}</td></tr>
<tr><td style="padding:0 28px;font-size:15px">${escapeHtml(greeting)}</td></tr>
<tr><td style="padding:12px 28px 0;font-size:18px;font-weight:600">${escapeHtml(n.title)}</td></tr>
<tr><td style="padding:8px 28px 0;font-size:15px;line-height:1.5;white-space:pre-wrap">${escapeHtml(n.body)}</td></tr>
${href ? `<tr><td style="padding:20px 28px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:#16A36A;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:10px">Open in Tap &amp; Toggle</a></td></tr>` : ""}
<tr><td style="padding:24px 28px;font-size:12px;color:#718078">You get this because you use Tap &amp; Toggle with your society. You can turn off email updates in your profile.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${greeting}\n\n${n.title}\n\n${n.body}${href ? `\n\nOpen: ${href}` : ""}\n\n— ${from}\nTurn off email updates in your profile.`;
  return { subject, html, text };
}
