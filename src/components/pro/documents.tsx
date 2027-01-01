"use client";

import { compressImage, DOCUMENT_PHOTO } from "@/lib/compress-image";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileCheck2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { addProDocument, submitProApplication } from "@/lib/actions/pro";
import { useAction } from "@/lib/use-action";
import { applyToSociety } from "@/lib/actions/societies";
import { DOCUMENT_KINDS, DOCUMENT_KIND_LABEL, DOCUMENT_STATE, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "@/lib/pro-status";

type Doc = { id: string; kind: string; state: "pending" | "verified" | "rejected"; review_note: string | null };

/** ID and certificates. They go to a private bucket that only verification staff can read. */
export function DocumentUpload({ userId, documents }: { userId: string; documents: Doc[] }) {
  const hasId = documents.some((d) => d.kind === "id_proof" && d.state !== "rejected");
  const [kind, setKind] = useState<string>(hasId ? "certificate" : "id_proof");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function onFile(picked: File | undefined) {
    if (!picked) return;
    let f = picked;
    if (!DOCUMENT_TYPES.includes(f.type)) return void toast.error("Use a JPG, PNG, WebP or PDF file.");
    if (f.size > MAX_DOCUMENT_BYTES) return void toast.error("That file is larger than 10 MB.");
    setBusy(true);
    try {
      f = await compressImage(f, DOCUMENT_PHOTO);
      const ext = f.type === "application/pdf" ? "pdf" : f.type.split("/")[1].replace("jpeg", "jpg");
      const path = `${userId}/${crypto.randomUUID()}.${ext}`;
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
    <div className="space-y-3">
      {documents.length > 0 && (
        <ul className="divide-y rounded-2xl border bg-card text-sm">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-3">
              <FileCheck2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">{DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}{d.review_note && <span className="block text-xs text-muted-foreground">{d.review_note}</span>}</span>
              <Badge tone={DOCUMENT_STATE[d.state][1]}>{DOCUMENT_STATE[d.state][0]}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-dashed p-4">
        <div className="min-w-[10rem] flex-1 space-y-1.5">
          <Label htmlFor="doc-kind">Document</Label>
          <NativeSelect id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{DOCUMENT_KIND_LABEL[k]}</option>)}
          </NativeSelect>
        </div>
        <input ref={input} type="file" accept={DOCUMENT_TYPES.join(",")} className="sr-only" id="doc-file" aria-label="Document file" onChange={(e) => onFile(e.target.files?.[0])} />
        <Button type="button" variant="outline" loading={busy} onClick={() => input.current?.click()}><Upload />Upload</Button>
        <p className="w-full text-xs text-muted-foreground">JPG, PNG, WebP or PDF, up to 10 MB. Only the people who verify Pros can open it. Customers never see it.</p>
      </div>
    </div>
  );
}

/** With `society`, one tap also sends it to the society that added them. */
export function SubmitApplication({ ready, label, society }: { ready: boolean; label: string; society?: { id: string; name: string } }) {
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" loading={pending} disabled={!ready} onClick={() => run(async () => { const r = await submitProApplication(); return r.ok && society ? applyToSociety(society.id) : r; }, { onSuccess: () => router.push(society ? "/pro/society" : "/pro") })}>{label}</Button>
      {society && <p className="text-sm text-muted-foreground">{society.name}&apos;s admin will see your profile and photo ID, so they can check them.</p>}
      {!ready && <p className="text-center text-xs text-muted-foreground">Upload a photo ID first.</p>}
    </div>
  );
}
