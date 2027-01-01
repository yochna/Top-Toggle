"use client";

import { useEffect, useMemo, useState } from "react";
import { Camera, ImageIcon, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_PHOTOS } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { checkPhoto, uploadBookingPhotos } from "./upload";

function pickPhotos(list: FileList | null, room: number): File[] {
  const ok: File[] = [];
  for (const f of Array.from(list ?? [])) {
    const err = checkPhoto(f);
    if (err) toast.error(err);
    else ok.push(f);
  }
  return ok.slice(0, room);
}

// No HEIC here: an iPhone then hands over a JPG, which every browser can open.
const ACCEPT = "image/jpeg,image/png,image/webp";

function Thumb({ src, n, onRemove }: { src: string | null; n: number; onRemove: () => void }) {
  return (
    <div className="relative h-24 w-24 animate-pop overflow-hidden rounded-xl border bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={`Photo ${n}`} className="h-full w-full object-cover" /> : <span className="flex h-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground"><ImageIcon className="h-6 w-6" aria-hidden />Photo {n}</span>}
      <button type="button" aria-label={`Remove photo ${n}`} onClick={onRemove} className="absolute right-0 top-0 p-1.5"><span className="block rounded-full bg-black/65 p-1 text-white"><X className="h-3.5 w-3.5" /></span></button>
    </div>
  );
}

function AddTile({ busy, big, onPick }: { busy?: boolean; big?: boolean; onPick: (f: FileList | null) => void }) {
  return (
    <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-primary/35 bg-card text-sm font-medium text-brand-deep hover:border-primary focus-within:ring-4 focus-within:ring-primary/15", big ? "h-32 w-full" : "h-24 w-24")}>
      {busy ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden /> : <Camera className="h-6 w-6" aria-hidden />}
      {busy ? "Adding photo…" : big ? "Take or choose a photo" : "Add"}
      <input type="file" accept={ACCEPT} multiple disabled={busy} className="sr-only" data-testid="photo-input" onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
    </label>
  );
}

/** Photos kept on the phone until the form is sent. */
export function PhotoPicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {files.map((_, i) => <Thumb key={i} src={urls[i]} n={i + 1} onRemove={() => onChange(files.filter((_, j) => j !== i))} />)}
        {files.length < MAX_PHOTOS && <AddTile big={!files.length} onPick={(l) => onChange([...files, ...pickPhotos(l, MAX_PHOTOS - files.length)])} />}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">Up to {MAX_PHOTOS} photos. We make them smaller before sending, to save your data.</p>
    </div>
  );
}

/** A photo that is already uploaded. The thumbnail is small enough to keep in the draft. */
export type SavedPhoto = { path: string; thumb: string | null };

async function thumbnail(f: File): Promise<string | null> {
  try {
    const img = await createImageBitmap(f);
    const k = 160 / Math.max(img.width, img.height);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    return c.toDataURL("image/jpeg", 0.6);
  } catch {
    return null; // HEIC on most browsers: the photo still uploads.
  }
}

/** Uploads as soon as a photo is picked, so leaving the page to add an address doesn't lose it. */
export function BookingPhotos({ folder, photos, onChange }: { folder: string; photos: SavedPhoto[]; onChange: (f: (p: SavedPhoto[]) => SavedPhoto[]) => void }) {
  const [busy, setBusy] = useState(false);
  async function add(list: FileList | null) {
    const picked = pickPhotos(list, MAX_PHOTOS - photos.length);
    if (!picked.length || !folder) return;
    setBusy(true);
    for (const f of picked) {
      const [thumb, up] = await Promise.all([thumbnail(f), uploadBookingPhotos(folder, [f]).catch(() => ({ paths: [] as string[] }))]);
      if (up.paths[0]) onChange((p) => [...p, { path: up.paths[0], thumb }]);
      else toast.error(`${f.name} didn't upload. Check your connection, or take the photo again as a JPG.`);
    }
    setBusy(false);
  }
  return (
    <div aria-busy={busy}>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, i) => <Thumb key={p.path} src={p.thumb} n={i + 1} onRemove={() => onChange((all) => all.filter((x) => x.path !== p.path))} />)}
        {photos.length < MAX_PHOTOS && <AddTile busy={busy} big={!photos.length} onPick={add} />}
      </div>
    </div>
  );
}
