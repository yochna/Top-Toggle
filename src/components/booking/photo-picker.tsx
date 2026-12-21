"use client";

import { useEffect, useMemo } from "react";
import { Camera, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_PHOTOS } from "@/lib/bookings";
import { checkPhoto } from "./upload";

export function PhotoPicker({ files, onChange, required }: { files: File[]; onChange: (f: File[]) => void; required?: boolean }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <div key={i} className="relative h-20 w-20 overflow-hidden rounded-xl border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[i]} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {files.length < MAX_PHOTOS && (
          <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-xs text-muted-foreground hover:border-primary/50">
            <Camera className="h-5 w-5" />
            Add
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              capture="environment"
              multiple
              className="sr-only"
              data-testid="photo-input"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = "";
                const ok: File[] = [];
                for (const f of picked) {
                  const err = checkPhoto(f);
                  if (err) toast.error(err);
                  else ok.push(f);
                }
                onChange([...files, ...ok].slice(0, MAX_PHOTOS));
              }}
            />
          </label>
        )}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{required ? "A photo is required for this service." : "Optional — a photo helps the technician come prepared."} Up to {MAX_PHOTOS}.</p>
    </div>
  );
}
