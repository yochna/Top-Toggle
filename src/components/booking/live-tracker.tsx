"use client";

import { useEffect, useState } from "react";
import { Navigation } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { MapView, mapsConfigured, type MapPoint } from "@/components/map/map-view";

type Loc = { lat: number; lng: number; recorded_at: string; accuracy_m: number | null };

function km(a: MapPoint, b: MapPoint) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

/**
 * Customer's view of the Pro travelling. Reads pro_locations (RLS: only
 * people who can see this job) every 10 seconds. Shows nothing invented:
 * if the Pro hasn't shared a location, it says so.
 */
export function LiveTracker({ bookingId, home }: { bookingId: string; home: MapPoint | null }) {
  const [loc, setLoc] = useState<Loc | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    async function load() {
      const { data } = await supabase.from("pro_locations").select("lat, lng, recorded_at, accuracy_m").eq("booking_id", bookingId).maybeSingle();
      if (alive) setLoc(data ? { lat: Number(data.lat), lng: Number(data.lng), recorded_at: data.recorded_at, accuracy_m: data.accuracy_m } : null);
    }
    load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 10_000);
    const c = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => { alive = false; window.clearInterval(t); window.clearInterval(c); };
  }, [bookingId]);

  const pro = loc ? { lat: loc.lat, lng: loc.lng } : null;
  const stale = loc ? now - new Date(loc.recorded_at).getTime() > 5 * 60_000 : false;

  return (
    <section className="overflow-hidden rounded-2xl border bg-card">
      {mapsConfigured() && (pro || home) ? <MapView home={home} pro={pro} className="h-56 rounded-none border-0 border-b" /> : null}
      <div className="flex items-center gap-3 px-4 py-3 text-sm">
        <Navigation className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        <p className="flex-1" aria-live="polite">
          {!loc && "Your Pro is on the way. Their location will show here if they share it."}
          {loc && (
            <>
              {home ? <span className="font-medium">About {km(pro!, home).toFixed(1)} km away (straight line)</span> : <span className="font-medium">Location shared</span>}
              <span className="text-muted-foreground"> · updated {ago(loc.recorded_at, now)}{stale ? ". It may be out of date." : ""}</span>
            </>
          )}
        </p>
      </div>
    </section>
  );
}
