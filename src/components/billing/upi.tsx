import { encode } from "uqr";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/bookings";
import { upiLink } from "@/lib/upi";
import { cn } from "@/lib/utils";
import { CopyText } from "./copy-text";

export function UpiQr({ link, label, className }: { link: string; label: string; className?: string }) {
  const { data, size } = encode(link, { border: 4 });
  const path = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={cn("mx-auto w-52 rounded-xl border bg-white", className)}>
      <path d={path} fill="#000" />
    </svg>
  );
}

/**
 * Pay someone by UPI. `scan`: the payer scans this screen. Otherwise the payer
 * is holding this phone, so a button opens their UPI app and the QR is for
 * larger screens.
 */
export function UpiPay({ upiId, name, amount, note, scan }: { upiId: string; name: string; amount: number; note: string; scan?: boolean }) {
  const link = upiLink({ upiId, name, amount, note });
  return (
    <div className="space-y-3">
      <UpiQr link={link} label={`UPI QR code to pay ${inr(amount)} to ${name}`} className={scan ? undefined : "hidden sm:block"} />
      {!scan && <Button asChild size="lg" className="w-full sm:hidden"><a href={link}><Smartphone />Pay {inr(amount)} with a UPI app</a></Button>}
      <p className="flex items-center justify-center gap-2 text-sm"><span className="min-w-0 text-center">{name} <span className="inline-block break-all font-medium">{upiId}</span></span>{!scan && <CopyText text={upiId} label="Copy UPI ID" />}</p>
    </div>
  );
}
