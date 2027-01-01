"use client";

import { compressImage, MAX_PICKED_PHOTO } from "@/lib/compress-image";
import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { setAvatar, setProPhoto } from "@/lib/actions/pro";
import { initials } from "@/lib/utils";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function ext(f: File) {
  return (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
}

/**
 * Profile photo, for customers (private "avatars") and Pros ("pro-photos",
 * shown to the customers they visit). Never required: initials show instead.
 */
export function PhotoUpload({ userId, url, name, verified, customer }: { userId: string; url: string | null; name: string; verified?: boolean; customer?: boolean }) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
    const save = (path: string | null) => (customer ? setAvatar(path) : setProPhoto(path));
  const sure = (q: string) => !verified || window.confirm(q);

  async function onFile(picked: File | undefined) {
    if (input.current) input.current.value = "";
    if (!picked) return;
    let f = picked;
    if (!PHOTO_TYPES.includes(f.type)) return void toast.error("Use a JPG, PNG or WebP photo.");
    if (f.size > MAX_PICKED_PHOTO) return void toast.error("That photo is larger than 30 MB.");
    if (!sure("A new photo has to be checked before customers see it, and you'll be off duty until then. Change it?")) return;
    setBusy(true);
    try {
      f = await compressImage(f, { maxSide: 800, target: 200 * 1024 });
      if (f.size > (customer ? 2 : 3) * 1024 * 1024) return void toast.error("That photo is too large. Choose another one.");
      const path = `${userId}/${crypto.randomUUID()}.${ext(f)}`;
      const { error } = await createClient().storage.from(customer ? "avatars" : "pro-photos").upload(path, f, { contentType: f.type, upsert: false });
      if (error) return void toast.error("The photo didn't upload. Check your connection and try again.");
      const r = await save(path);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!sure("Removing your photo means a new check, and you'll be off duty until then. Remove it?")) return;
    setBusy(true);
    const r = await save(null);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(r.message);
    router.refresh();
  }

  return (
    <div className="flex items-center gap-4">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Your profile photo" className="h-16 w-16 rounded-2xl object-cover" />
      ) : (
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-mint font-display text-xl font-bold text-brand-deep">{initials(name)}</span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <input ref={input} type="file" accept={PHOTO_TYPES.join(",")} className="sr-only" id="photo-file" aria-label="Choose a profile photo" onChange={(e) => onFile(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => input.current?.click()}><Camera />{url ? "Change photo" : "Add a photo"}</Button>
          {url && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>Remove</Button>}
        </div>
        <p className="text-xs text-muted-foreground">{customer ? "Optional. Only you and our team can see it." : `A clear face photo helps customers know it's you at the door.${verified ? " A new photo needs a quick check." : ""}`}</p>
      </div>
    </div>
  );
}
