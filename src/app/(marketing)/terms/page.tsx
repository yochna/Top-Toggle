import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12">
      <h1 className="text-3xl font-semibold">Terms of use</h1>
      <p className="mt-2 text-sm text-muted-foreground">Draft — to be reviewed before launch.</p>
      <div className="mt-8 space-y-6 text-[15px] leading-7">
        <section>
          <h2 className="text-lg font-semibold">The service</h2>
          <p className="mt-1">Tap &amp; Toggle is software your society uses to take and manage maintenance requests. Work is carried out by your society&apos;s staff or vendors it has approved; the society sets prices and is responsible for the work.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your account</h2>
          <p className="mt-1">Keep your sign-in details private. Book only for flats you are authorised for. Don&apos;t upload unlawful content or other people&apos;s personal information.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Estimates and payments</h2>
          <p className="mt-1">Chargeable extra work needs your approval in the app. Payments are recorded by your society; online payments, where enabled, are processed by a licensed payment gateway.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Emergencies</h2>
          <p className="mt-1">For fire, gas leaks, electrocution or flooding risk, call emergency services and your society&apos;s security desk first. The app is not an emergency service.</p>
        </section>
      </div>
    </main>
  );
}
