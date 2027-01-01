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
          <p className="mt-1">Tap &amp; Toggle is the data fiduciary for the data customers and Pros give us to arrange home-service visits.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">What we collect</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Name, mobile number and/or email, and the addresses you save — to identify you and send the right Pro to your home.</li>
            <li>For Pros: skills, base location, travel radius and the ID documents you upload for verification, or that a society admin uploads with your permission, and the notes a society admin makes while checking you.</li>
            <li>Service requests, photos you upload, appointment times, estimates, payments and ratings. For the visit charge: the UPI reference you enter and a screenshot if you add one. A profile photo, if you choose to add one.</li>
            <li>Your phone&apos;s location at the moment a Pro taps &ldquo;I&apos;ve arrived&rdquo; (Pros only), kept as proof of the visit.</li>
            <li>If you message us on WhatsApp: your number and the messages, deleted after 90 days.</li>
            <li>If you turn on phone alerts: an address for your browser, removed when you turn them off or sign out there.</li>
            <li>If you send feedback or a support request: your message, a screenshot if you add one, and the contact details you type. The rest of the help chat isn&apos;t saved by us.</li>
            <li>Sign-in and security logs.</li>
          </ul>
          <p className="mt-2">Location: if you pin your address on the map or use your phone&apos;s location, we store that point with the address. If you speak instead of typing, your browser turns speech into text, and may use its maker&apos;s service to do so. We only receive the text. A Pro&apos;s live location is shared only while they are on the way to a job, and deleted when they arrive or the job ends. We do not sell data or show ads.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Who can see it</h2>
          <p className="mt-1">Your name, address and phone are shown only to our team and to the Pro who gets your visit, while the job is active. Society admins see the Pros in their own society, their documents, and how many jobs they did there; they don&apos;t see your name, phone or address. Our operations and support staff see what they need for their role, and we keep a record when they open a job or customer. Customers see a Pro&apos;s name, photo, rating and, during an active job, their phone number.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Services we use</h2>
          <p className="mt-1">If you pay online, Razorpay handles the payment; we never see your card number, UPI PIN or bank login. WhatsApp messages travel through Meta. Phone alerts travel, encrypted, through your browser&apos;s maker (such as Google or Apple). Our help chat and WhatsApp assistant are automated and may use an AI provider (Anthropic) to understand your message and write a reply. It gets the text of the chat and the booking details you ask about, not your address or phone number unless you type them. The website&apos;s help chat may use Google Gemini instead. It gets your questions and, while you fill in a booking, the service, problem, description and time you have picked, with phone numbers, emails and booking numbers taken out. It never gets your address, your photos, your bookings or your account; Google may read them and use them to improve its products, so please leave out personal details. Send HUMAN for a person, or STOP to end the chat.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Photos</h2>
          <p className="mt-1">Photos are stored privately and shown only through short-lived links to people who can see the booking. A Pro can open them until the job is closed. We delete all photos of a job 7 days after it is over. If there is an open complaint, or money still to settle, we keep them until that is done. Please avoid capturing people or documents.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your rights</h2>
          <p className="mt-1">You can ask for access, correction or erasure of your data, withdraw consent, and nominate someone to act for you. Booking and payment records may be retained as required by law and for dispute resolution.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-1">Write to {contact ? <a className="underline" href={`mailto:${contact}`}>{contact}</a> : "our privacy contact (to be published before launch)"}.</p>
        </section>
      </div>
    </main>
  );
}
