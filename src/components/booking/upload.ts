"use client";

import { createClient } from "@/lib/supabase/client";
import { PHOTO_TYPES } from "@/lib/bookings";
import { compressImage, MAX_PICKED_PHOTO, MAX_STORED_PHOTO } from "@/lib/compress-image";

export function checkPhoto(f: File): string | null {
  if (!PHOTO_TYPES.includes(f.type)) return `${f.name}: use a JPG, PNG, WebP or HEIC photo.`;
  if (f.size > MAX_PICKED_PHOTO) return `${f.name} is larger than 30 MB.`;
  return null;
}

/** Makes photos small, then uploads them to the private booking-media bucket; returns storage paths. */
export async function uploadBookingPhotos(bookingId: string, files: File[]) {
  const supabase = createClient();
  const paths: string[] = [];
  const failed: string[] = [];
  for (const original of files) {
    const f = await compressImage(original);
    // Only when this browser couldn't open the picture.
    if (f.size > MAX_STORED_PHOTO) { failed.push(original.name); continue; }
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    const path = `${bookingId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("booking-media").upload(path, f, { contentType: f.type, upsert: false });
    if (error) failed.push(original.name);
    else paths.push(path);
  }
  return { paths, failed };
}
