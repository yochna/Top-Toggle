"use client";

import { createClient } from "@/lib/supabase/client";
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/bookings";

export function checkPhoto(f: File): string | null {
  if (!PHOTO_TYPES.includes(f.type)) return `${f.name}: use a JPG, PNG, WebP or HEIC photo.`;
  if (f.size > MAX_PHOTO_BYTES) return `${f.name} is larger than 8 MB.`;
  return null;
}

/** Uploads photos to the private booking-media bucket; returns storage paths. */
export async function uploadBookingPhotos(societyId: string, bookingId: string, files: File[]) {
  const supabase = createClient();
  const paths: string[] = [];
  const failed: string[] = [];
  for (const f of files) {
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    const path = `${societyId}/${bookingId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("booking-media").upload(path, f, { contentType: f.type, upsert: false });
    if (error) failed.push(f.name);
    else paths.push(path);
  }
  return { paths, failed };
}
