import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { requireUser } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getMyPro, proSettings } from "@/lib/pro";
import { ProProfileForm } from "@/components/pro/profile-form";
import { cn } from "@/lib/utils";

export const metadata = { title: "Join as a Pro" };

function Steps() {
  const items = ["Your work", "Payout details", "You're live"];
  return (
    <ol className="mb-6 flex items-center gap-2 text-sm" aria-label="Progress">
      {items.map((t, i) => (
        <li key={t} className="flex flex-1 items-center gap-2">
          <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
            i === 0 ? "bg-brand-deep text-white" : "bg-muted text-muted-foreground")}>
            {i === 0 ? "1" : i + 1}
          </span>
          <span className={cn(i === 0 ? "font-medium" : "text-muted-foreground")}>{t}</span>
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

  const editing = !pro || searchParams.edit === "1" || pro.status !== "approved";
  if (pro && pro.status === "approved" && !editing) redirect("/pro");

  return (
    <div className="mx-auto max-w-2xl">
      <Steps />
      <div className="animate-rise">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em]">
          {pro ? "Edit your Pro profile" : "Pick up repair jobs near you"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {pro
            ? "Changes apply to new jobs straight away."
            : "Tell us what you do, where you work and how we should pay you. No ID upload or review — you're live as soon as you save."}
        </p>
        <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-brand-deep">
          <CheckCircle2 className="h-4 w-4" aria-hidden /> Basic info + payout details only. Takes about two minutes.
        </p>
      </div>
      <div className="mt-8">
        <ProProfileForm
          skills={cats.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))}
          maxRadiusKm={settings.maxRadiusKm}
          submitLabel={pro ? "Save changes" : "Start taking jobs"}
          next={pro ? "/pro/profile" : "/pro"}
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
            bankAccountHolder: pro?.bankAccountHolder ?? "",
            bankAccountNumber: pro?.bankAccountNumber ?? "",
            bankIfsc: pro?.bankIfsc ?? "",
          }}
        />
      </div>
    </div>
  );
}
