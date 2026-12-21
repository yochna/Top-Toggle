import { Check, Phone, Star } from "lucide-react";

/**
 * Static picture of the customer's job screen at the moment a Pro asks for
 * extra work: the job pauses until the customer approves. Labelled as an
 * example; the names and amounts are illustrative.
 */
export function EstimateDemo() {
  return (
    <figure className="relative mx-auto w-full max-w-[340px]">
      <div className="rounded-[2.6rem] bg-brand-charcoal p-2.5 shadow-[0_40px_80px_-40px_rgba(32,43,41,.55)]">
        <div className="overflow-hidden rounded-[2.1rem] bg-[#F7F9F7]">
          {/* status bar */}
          <div className="flex items-center justify-between px-6 pb-2 pt-3 text-[11px] font-semibold text-brand-charcoal">
            <span>4:52</span>
            <span className="h-4 w-16 rounded-full bg-brand-charcoal" aria-hidden />
            <span className="tabular-nums">5G</span>
          </div>

          <div className="space-y-3 px-4 pb-5">
            <div>
              <p className="text-[11px] text-brand-muted">TT-2612-0042 · Example</p>
              <p className="font-display text-[17px] font-semibold leading-tight text-brand-charcoal">Ceiling fan not spinning</p>
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#FFF4DC] px-2 py-0.5 text-[11px] font-semibold text-[#8a5300]">
                Waiting for your approval
              </span>
            </div>

            {/* Pro */}
            <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(32,43,41,.06)]">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-deep text-xs font-semibold text-white">RP</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-brand-charcoal">Ravi P.</p>
                <p className="flex items-center gap-1 text-[11px] text-brand-muted">
                  <Star className="h-3 w-3 fill-[#F2A93B] text-[#F2A93B]" aria-hidden /> 4.8 · Electrician
                </p>
              </div>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-mint text-brand-deep" aria-hidden>
                <Phone className="h-4 w-4" />
              </span>
            </div>

            {/* Estimate */}
            <div className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_-12px_rgba(23,107,67,.35)] ring-1 ring-brand-green/25">
              <p className="text-sm font-semibold text-brand-charcoal">Estimate for extra work</p>
              <p className="mt-0.5 text-[12px] text-brand-muted">Capacitor has failed. Replace and test.</p>
              <dl className="mt-3 space-y-1.5 text-[13px]">
                <div className="flex justify-between"><dt className="text-brand-muted">Fan capacitor 2.5 µF</dt><dd className="tabular-nums">₹90</dd></div>
                <div className="flex justify-between"><dt className="text-brand-muted">Labour</dt><dd className="tabular-nums">₹60</dd></div>
                <div className="flex justify-between border-t border-dashed pt-1.5 font-semibold text-brand-charcoal"><dt>Adds to your bill</dt><dd className="tabular-nums">₹150</dd></div>
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <span className="flex h-10 items-center justify-center rounded-xl border text-[13px] font-medium text-brand-charcoal">Decline</span>
                <span className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand-green text-[13px] font-semibold text-white">
                  <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Approve
                </span>
              </div>
            </div>

            <p className="px-1 text-center text-[11px] leading-snug text-brand-muted">The Pro can&apos;t continue until you choose.</p>
          </div>
        </div>
      </div>
      <figcaption className="sr-only">
        Example of the job screen: the Pro has sent an estimate for a ₹150 capacitor replacement, and the job waits for the customer to approve or decline.
      </figcaption>
    </figure>
  );
}
