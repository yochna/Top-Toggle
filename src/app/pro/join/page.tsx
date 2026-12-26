import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { requireUser } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPro, listMyDocuments, proSettings } from "@/lib/pro";
import { getMySocieties, openSocietyInvite } from "@/lib/societies";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { DocumentUpload, SubmitApplication } from "@/components/pro/documents";
import { ProProfileForm } from "@/components/pro/profile-form";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Join as a Pro" };

function Steps({ current }: { current: number }) {
  const items = ["Your work", "Photo ID", "Review"];
  return (
    <ol className="mb-6 flex items-center gap-2 text-sm" aria-label="Progress">
      {items.map((t, i) => (
        <li key={t} className="flex flex-1 items-center gap-2" aria-current={i === current ? "step" : undefined}>
          <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", i <= current ? "bg-brand-deep text-white" : "bg-muted text-muted-foreground")}>
            {i < current ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
          </span>
          <span className={cn(i === current ? "font-medium" : "text-muted-foreground")}>{t}</span>
          {i < items.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export default async function JoinPage(props: { searchParams: Promise<{ edit?: string; invite?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireUser();
  if (ctx.isStaff) redirect("/admin");
  const [pro, cats, settings, invite] = await Promise.all([getMyPro(), getCatalogue(), proSettings(), openSocietyInvite(searchParams.invite)]);
  if (pro && ["suspended", "deactivated"].includes(pro.status)) redirect("/pro");
  const editing = searchParams.edit === "1";
  if (pro?.status === "approved" && !editing) redirect(invite ? "/pro/society" : "/pro");
  const badLink = searchParams.invite && !invite && <p className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This invitation link has been used or has ended. You can still sign up, or ask the society for a new link.</p>;

  // Second step: documents, then submit for review.
  if (pro && !editing) {
    const [documents, mine] = await Promise.all([listMyDocuments(pro.id), getMySocieties()]);
    const from = mine.invites[0];
    const hasId = documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
    const waiting = pro.status === "pending";
    // The society already added their photo ID.
    const filled = !!invite?.verified && hasId && !waiting;
    return (
      <div className="mx-auto max-w-2xl space-y-8">
        <div>
          <Steps current={waiting && hasId ? 2 : 1} />
          <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">{waiting && hasId ? "We're checking your details" : filled ? "Almost done" : "Verify who you are"}</h1>
          <p className="mt-2 text-muted-foreground">
            {waiting && hasId ? "Next, apply to a society you work in. Its admin completes the checks, and you can get jobs once they approve you." : filled ? `${invite.society} has your photo ID, so there is nothing to upload. Send them your details and they can approve you.` : "Customers let you into their homes, so a photo ID is checked before your first job. Aadhaar, PAN, driving licence, voter ID or passport all work."}
          </p>
          {pro.statusNote && !(waiting && hasId) && <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{pro.statusNote}</p>}
        </div>
        {waiting && hasId ? (
          <>
            <AutoRefresh seconds={30} />
            <Button asChild size="lg" className="w-full"><Link href="/pro/society">Choose a society</Link></Button>
            <details className="rounded-2xl border bg-card px-4 py-3 text-sm">
              <summary className="cursor-pointer font-medium">My documents</summary>
              <div className="mt-4"><DocumentUpload userId={ctx.userId} documents={documents} /></div>
            </details>
          </>
        ) : <DocumentUpload userId={ctx.userId} documents={documents} />}
        {(pro.status === "draft" || pro.status === "rejected") && <SubmitApplication ready={hasId} label={pro.status === "rejected" ? "Submit again" : from ? `Send to ${from.name}` : "Submit for review"} society={from && { id: from.society_id, name: from.name }} />}
        <p className="text-center text-sm"><Link className="text-muted-foreground underline underline-offset-4" href="/pro/join?edit=1">Edit my details</Link></p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      {badLink}
      {invite && !pro && <p className="mb-6 rounded-2xl bg-secondary px-4 py-3 text-sm text-secondary-foreground"><span className="font-semibold">{invite.society} added you.</span> We&apos;ve filled in what they told us. {invite.verified ? <>Check it and add your UPI ID. If you change your name or phone number, {invite.society} has to check you again.</> : <>Correct anything that&apos;s wrong.</>}</p>}
      {pro?.status !== "approved" && <Steps current={0} />}
      <div className="animate-rise">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">
          {pro ? "Edit your Pro profile" : "Get repair jobs in your area"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {pro?.status === "approved"
            ? "Changing your name or phone number, or adding a new skill, starts your checks again, and you can't get new jobs until they're done. You can't change your number while you have a job. Other changes apply straight away."
            : invite?.verified && !pro ? "Check what your society filled in, and tell us how we should pay you."
            : "Tell us what you do, where you work and how we should pay you. Next, you'll add a photo ID and apply to a society."}
        </p>
      </div>
      <div className="mt-8">
        <ProProfileForm
          skills={cats.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))}
          maxRadiusKm={settings.maxRadiusKm}
          submitLabel={pro ? "Save changes" : "Save and continue"}
          next={pro?.status === "approved" ? "/pro/profile" : invite ? `/pro/join?invite=${searchParams.invite}` : "/pro/join"}
          initial={{
            fullName: pro?.fullName ?? (invite?.verified ? invite.name : null) ?? ctx.profile?.full_name ?? "",
            phone: pro?.phone ?? (invite?.verified ? invite.phone : null) ?? ctx.phone ?? invite?.phone ?? "",
            bio: pro?.bio ?? "",
            experienceYears: pro?.experienceYears ?? invite?.experience_years ?? 0,
            skills: pro?.skills ?? cats.filter((c) => invite?.skills.includes(c.id)).map((c) => c.id),
            baseArea: pro?.baseArea ?? invite?.base_area ?? invite?.area ?? "",
            basePincode: pro?.basePincode ?? invite?.base_pincode ?? invite?.pincode ?? "",
            baseLat: pro?.baseLat ?? null,
            baseLng: pro?.baseLng ?? null,
            radiusKm: pro?.radiusKm ?? settings.defaultRadiusKm,
            servicePincodes: (pro?.servicePincodes ?? []).join(", "),
            bankUpiId: pro?.bankUpiId ?? "",
          }}
        />
      </div>
    </div>
  );
}
