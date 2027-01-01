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
          <p className="mt-1">Tap &amp; Toggle connects customers who need home repairs with independent service professionals (&ldquo;Pros&rdquo;). Before a Pro can be given a job, the admin of a participating society checks and approves them. Our team approves or rejects each request, except that some small jobs with a fixed price may be approved automatically. An approved request goes automatically to an available Pro approved by your society, or by another participating society if yours isn&apos;t listed or has stopped working with us. A booking is confirmed only when a Pro has been assigned. That Pro carries out the work.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your account</h2>
          <p className="mt-1">Keep your sign-in details private. Request repairs only for addresses where you are allowed to arrange work. Don&apos;t upload unlawful content or other people&apos;s personal information.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Estimates and payments</h2>
          <p className="mt-1">Chargeable extra work needs your approval in the app. You pay for the work once it is done: to the Pro in cash or by UPI, or online where the job page offers it. Payments are recorded in the app and a receipt is issued.</p>
          <p className="mt-2">A visit charge, shown before you send a request, is paid to Tap &amp; Toggle by UPI after the request is approved. The Pro sets off once the payment is confirmed. An urgent booking has a higher visit charge, which replaces the normal one.</p>
          <p className="mt-2">You can cancel a request yourself, free, until it is approved. After that you can ask to cancel from the job page, and our team decides whether to cancel and whether the visit charge is refunded.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Emergencies</h2>
          <p className="mt-1">For fire, gas leaks, electrocution or flooding risk, call emergency services (112) first. The app is not an emergency service.</p>
        </section>
      </div>
    </main>
  );
}
