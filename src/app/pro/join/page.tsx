import Link from "next/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { requireUser } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPro, listMyDocuments, proSettings } from "@/lib/pro";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { DocumentUpload, SubmitApplication } from "@/components/pro/documents";
import { ProProfileForm } from "@/components/pro/profile-form";
import { cn } from "@/lib/utils";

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

export default async function JoinPage(props: { searchParams: Promise<{ edit?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireUser();
  if (ctx.isStaff) redirect("/admin");
  const [pro, cats, settings] = await Promise.all([getMyPro(), getCatalogue(), proSettings()]);
  if (pro && ["suspended", "deactivated"].includes(pro.status)) redirect("/pro");
  const editing = searchParams.edit === "1";
  if (pro?.status === "approved" && !editing) redirect("/pro");

  // Second step: documents, then submit for review.
  if (pro && !editing) {
    const documents = await listMyDocuments(pro.id);
    const hasId = documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
    const waiting = pro.status === "pending";
    return (
      <div className="mx-auto max-w-2xl space-y-8">
        <div>
          <Steps current={waiting && hasId ? 2 : 1} />
          <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">{waiting && hasId ? "We're checking your details" : "Verify who you are"}</h1>
          <p className="mt-2 text-muted-foreground">
            {waiting && hasId ? "There's nothing more for you to do. Our team is looking at your photo ID, and this page moves on by itself once you're verified. Then go on duty to see jobs." : "Customers let you into their homes, so our team checks a photo ID before your first job. Aadhaar, PAN, driving licence, voter ID or passport all work."}
          </p>
          {pro.statusNote && !(waiting && hasId) && <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{pro.statusNote}</p>}
        </div>
        {waiting && hasId ? (
          <>
            <AutoRefresh seconds={30} />
            <details className="rounded-2xl border bg-card px-4 py-3 text-sm">
              <summary className="cursor-pointer font-medium">My documents</summary>
              <div className="mt-4"><DocumentUpload userId={ctx.userId} documents={documents} /></div>
            </details>
          </>
        ) : <DocumentUpload userId={ctx.userId} documents={documents} />}
        {(pro.status === "draft" || pro.status === "rejected") && <SubmitApplication ready={hasId} label={pro.status === "rejected" ? "Submit again" : "Submit for review"} />}
        <p className="text-center text-sm"><Link className="text-muted-foreground underline underline-offset-4" href="/pro/join?edit=1">Edit my details</Link></p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      {pro?.status !== "approved" && <Steps current={0} />}
      <div className="animate-rise">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">
          {pro ? "Edit your Pro profile" : "Pick up repair jobs near you"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {pro?.status === "approved"
            ? "Changing your name or adding a new skill sends your profile for a fresh check, and you go off duty until it's done. Other changes apply straight away."
            : "Tell us what you do, where you work and how we should pay you. Next, you'll add a photo ID for our team to check."}
        </p>
      </div>
      <div className="mt-8">
        <ProProfileForm
          skills={cats.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))}
          maxRadiusKm={settings.maxRadiusKm}
          submitLabel={pro ? "Save changes" : "Save and continue"}
          next={pro?.status === "approved" ? "/pro/profile" : "/pro/join"}
          initial={{
            fullName: pro?.fullName ?? ctx.profile?.full_name ?? "",
            phone: pro?.phone ?? ctx.phone ?? "",
            bio: pro?.bio ?? "",
            experienceYears: pro?.experienceYears ?? 0,
            skills: pro?.skills ?? [],
            baseArea: pro?.baseArea ?? "",
            basePincode: pro?.basePincode ?? "",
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
