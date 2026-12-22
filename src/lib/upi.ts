/** Fixed-amount UPI payment link, as NPCI's deep-link format defines it. QR codes carry the same text. */
export function upiLink(p: { upiId: string; name: string; amount: number; note: string }): string {
  const q = [
    // Some UPI apps don't decode an escaped "@", so it stays as is.
    ["pa", encodeURIComponent(p.upiId).replace("%40", "@")],
    ["pn", encodeURIComponent(p.name)],
    ["am", p.amount.toFixed(2)],
    ["cu", "INR"],
    ["tn", encodeURIComponent(p.note)],
  ];
  return `upi://pay?${q.map(([k, v]) => `${k}=${v}`).join("&")}`;
}

/** Razorpay's dummy IDs (success@razorpay, failure@razorpay). No UPI app can pay them. */
export const isTestUpi = (upiId: string | null | undefined) => /@razorpay$/i.test(upiId?.trim() ?? "");
