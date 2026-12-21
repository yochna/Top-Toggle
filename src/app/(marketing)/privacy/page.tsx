import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy notice" };

/**
 * Plain-language privacy notice. Review with counsel before launch; DPDP Rules
 * (2025) require a named Grievance Officer / contact — set via env.
 */
export default function PrivacyPage() {
  const contact = process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-3xl px-5 py-12">
      <h1 className="text-3xl font-semibold">Privacy notice</h1>
      <p className="mt-2 text-sm text-muted-foreground">How Tap &amp; Toggle handles personal data under the Digital Personal Data Protection Act, 2023.</p>
      <div className="mt-8 space-y-6 text-[15px] leading-7">
        <section>
          <h2 className="text-lg font-semibold">Who decides what data is used</h2>
          <p className="mt-1">Your residential society is the data fiduciary for its residents&apos; and technicians&apos; records. Tap &amp; Toggle processes that data on the society&apos;s behalf to run service bookings.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">What we collect</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Name, mobile number and/or email, and the flat you live in — to identify you and route requests.</li>
            <li>Service requests, photos you upload, appointment times, estimates, payments and ratings.</li>
            <li>Sign-in and security logs.</li>
          </ul>
          <p className="mt-2">We do not sell data, show ads, or track location continuously.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Who can see it</h2>
          <p className="mt-1">Society administrators and helpdesk staff of <em>your</em> society; the technician assigned to your job (only your name, flat and contact for that job); members of your own household for shared bookings. No other society can see your data.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Photos</h2>
          <p className="mt-1">Photos are stored privately and shown only through short-lived links to people who can see the booking. Please avoid capturing people or documents.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your rights</h2>
          <p className="mt-1">You can ask for access, correction or erasure of your data, withdraw consent, and nominate someone to act for you. Booking and payment records may be retained as required by law and for dispute resolution.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-1">Write to your society office, or {contact ? <a className="underline" href={`mailto:${contact}`}>{contact}</a> : "the platform privacy contact (to be published before launch)"}.</p>
        </section>
      </div>
    </main>
  );
}
