"use client";

import { useRef, useState } from "react";
import { Camera, FileUp } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { addProDocument, setProPhoto } from "@/lib/actions/pro";
import { DOCUMENT_LABEL, PRO_DOCUMENT_KINDS } from "@/lib/validation/pro";

const DOC_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function ext(f: File) {
  return (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
}

/** Uploads to the private pro-documents bucket under the user's own folder, then registers it. */
export function DocumentUpload({ userId, defaultKind = "id_proof" }: { userId: string; defaultKind?: (typeof PRO_DOCUMENT_KINDS)[number] }) {
  const [kind, setKind] = useState<string>(defaultKind);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (!DOC_TYPES.includes(f.type)) return void toast.error("Use a JPG, PNG, WebP photo or a PDF.");
    if (f.size > 10 * 1024 * 1024) return void toast.error("That file is larger than 10 MB.");
    setBusy(true);
    try {
      const path = `${userId}/${crypto.randomUUID()}.${ext(f)}`;
      const { error } = await createClient().storage.from("pro-documents").upload(path, f, { contentType: f.type, upsert: false });
      if (error) return void toast.error(`Upload failed: ${error.message}`);
      const r = await addProDocument(kind, path);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message);
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-40 flex-1 space-y-1.5">
        <Label htmlFor="doc-kind">Document</Label>
        <NativeSelect id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {PRO_DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{DOCUMENT_LABEL[k]}</option>)}
        </NativeSelect>
      </div>
      <input ref={input} type="file" accept={DOC_TYPES.join(",")} className="sr-only" id="doc-file" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button type="button" variant="outline" loading={busy} onClick={() => input.current?.click()}><FileUp />Upload</Button>
    </div>
  );
}

/** Profile photo, shown to customers on jobs you take. Stored in the public pro-photos bucket. */
export function PhotoUpload({ userId, url, name }: { userId: string; url: string | null; name: string }) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (!PHOTO_TYPES.includes(f.type)) return void toast.error("Use a JPG, PNG or WebP photo.");
    if (f.size > 3 * 1024 * 1024) return void toast.error("That photo is larger than 3 MB.");
    setBusy(true);
    try {
      const path = `${userId}/${crypto.randomUUID()}.${ext(f)}`;
      const { error } = await createClient().storage.from("pro-photos").upload(path, f, { contentType: f.type, upsert: false });
      if (error) return void toast.error(`Upload failed: ${error.message}`);
      const r = await setProPhoto(path);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message);
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex items-center gap-4">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-16 w-16 rounded-2xl object-cover" />
      ) : (
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-mint font-display text-xl font-bold text-brand-deep">{initials}</span>
      )}
      <div className="space-y-1">
        <input ref={input} type="file" accept={PHOTO_TYPES.join(",")} className="sr-only" id="photo-file" onChange={(e) => onFile(e.target.files?.[0])} />
        <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => input.current?.click()}><Camera />{url ? "Change photo" : "Add a photo"}</Button>
        <p className="text-xs text-muted-foreground">A clear face photo. Customers see it when you take their job.</p>
      </div>
    </div>
  );
}
