import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPro, proSettings } from "@/lib/pro";
import { ProProfileForm } from "@/components/pro/profile-form";
import { DocumentUpload, PhotoUpload } from "@/components/pro/uploads";
import { SubmitApplicationButton } from "@/components/pro/job-actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DOCUMENT_LABEL } from "@/lib/validation/pro";
import { fmtDate } from "@/lib/bookings";
import { cn } from "@/lib/utils";

export const metadata = { title: "Join as a Pro" };

const DOC_TONE = { pending: "amber", verified: "green", rejected: "red" } as const;
const DOC_STATE = { pending: "Being checked", verified: "Verified", rejected: "Rejected" } as const;

function Steps({ at }: { at: 1 | 2 | 3 }) {
  const items = ["Your work", "Verify", "Review"];
  return (
    <ol className="mb-6 flex items-center gap-2 text-sm" aria-label="Progress">
      {items.map((t, i) => (
        <li key={t} className="flex flex-1 items-center gap-2" aria-current={i + 1 === at ? "step" : undefined}>
          <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
            i + 1 < at ? "bg-primary text-primary-foreground" : i + 1 === at ? "bg-brand-deep text-white" : "bg-muted text-muted-foreground")}>
            {i + 1 < at ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
          </span>
          <span className={cn(i + 1 === at ? "font-medium" : "text-muted-foreground")}>{t}</span>
          {i < items.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export default async function JoinPage({ searchParams }: { searchParams: { edit?: string } }) {
  const ctx = await requireUser();
  if (ctx.isStaff) redirect("/admin");
  const [pro, cats, settings] = await Promise.all([getMyPro(), getCatalogue(), proSettings()]);
  const editing = !pro || searchParams.edit === "1";

  if (pro && !editing && !["draft", "rejected"].includes(pro.status)) redirect("/pro");

  if (editing) {
    return (
      <div>
        {!pro && <Steps at={1} />}
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">{pro ? "Edit your Pro profile" : "Pick up repair jobs near you"}</h1>
        <p className="mt-2 text-muted-foreground">
          {pro
            ? "Changes apply to new jobs straight away."
            : "Tell us what you do and where. After we check your ID, you'll see jobs from customers nearby and choose the ones you want."}
        </p>
        <div className="mt-8">
          <ProProfileForm
            skills={cats.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))}
            maxRadiusKm={settings.maxRadiusKm}
            submitLabel={pro ? "Save changes" : "Continue"}
            next={pro && pro.status !== "draft" && pro.status !== "rejected" ? "/pro/profile" : "/pro/join"}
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
            }}
          />
        </div>
      </div>
    );
  }

  // Verify step: photo + documents, then submit.
  const hasId = pro.documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
  return (
    <div>
      <Steps at={2} />
      <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">Verify who you are</h1>
      <p className="mt-2 text-muted-foreground">
        Customers let you into their homes. We check a photo ID for every Pro before they can take jobs. Only our team can see your documents.
      </p>

      {pro.status === "rejected" && (
        <div className="mt-5 flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <XCircle className="h-5 w-5 shrink-0" aria-hidden />
          <div><p className="font-medium">Your last application wasn&apos;t approved</p>{pro.statusNote && <p className="mt-0.5">{pro.statusNote}</p>}<p className="mt-1">Fix what&apos;s asked and send it again.</p></div>
        </div>
      )}

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-bold">Profile photo</h2>
        <PhotoUpload userId={ctx.userId} url={pro.photoUrl} name={pro.fullName} />
      </section>

      <section className="mt-8 space-y-3">
        <div>
          <h2 className="text-lg font-bold">Documents</h2>
          <p className="text-sm text-muted-foreground">A photo ID is required: Aadhaar, PAN, voter ID or driving licence. Certificates help.</p>
        </div>
        <DocumentUpload userId={ctx.userId} defaultKind={hasId ? "certificate" : "id_proof"} />
        {pro.documents.length > 0 && (
          <ul className="divide-y rounded-2xl border bg-card">
            {pro.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 p-3 text-sm">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex-1">
                  {DOCUMENT_LABEL[d.kind]} <span className="text-muted-foreground">· {fmtDate(d.createdAt)}</span>
                  {d.note && <span className="block text-xs text-muted-foreground">{d.note}</span>}
                </span>
                <Badge tone={DOC_TONE[d.state]}>{DOC_STATE[d.state]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10 space-y-3 rounded-2xl border bg-card p-5">
        <div className="flex gap-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <p className="text-sm text-muted-foreground">
            Our team reviews your profile and documents. You&apos;ll get a notification with the result. Until then you can&apos;t see or take jobs.
          </p>
        </div>
        <SubmitApplicationButton disabled={!hasId} />
        {!hasId && <p className="text-center text-xs text-muted-foreground">Upload a photo ID to send your application.</p>}
        <Button asChild variant="ghost" className="w-full"><Link href="/pro/join?edit=1">Edit profile details</Link></Button>
      </section>
    </div>
  );
}
