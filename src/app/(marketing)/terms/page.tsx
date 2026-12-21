import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12">
      <h1 className="text-3xl font-semibold">Terms of use</h1>
      <p className="mt-2 text-sm text-muted-foreground">Plain-language terms for using the Tap &amp; Toggle booking platform.</p>
      <div className="mt-8 space-y-6 text-[15px] leading-7">
        <section>
          <h2 className="text-lg font-semibold">The service</h2>
          <p className="mt-1">Tap &amp; Toggle connects customers who need home repairs with independent service professionals (&ldquo;Pros&rdquo;). Pros sign up with basic details and a way to be paid. The Pro who takes your job carries out the work.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your account</h2>
          <p className="mt-1">Keep your sign-in details private. Request repairs only for addresses where you are allowed to arrange work. Don&apos;t upload unlawful content or other people&apos;s personal information.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Estimates and payments</h2>
          <p className="mt-1">Chargeable extra work needs your approval in the app. You pay the Pro directly in cash or by UPI after the work; the payment is recorded in the app and a receipt is issued. Online payment is not offered yet.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Emergencies</h2>
          <p className="mt-1">For fire, gas leaks, electrocution or flooding risk, call emergency services (112) first. The app is not an emergency service.</p>
        </section>
      </div>
    </main>
  );
}
