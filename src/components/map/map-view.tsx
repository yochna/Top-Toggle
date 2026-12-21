"use client";

import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { cn } from "@/lib/utils";

export type MapPoint = { lat: number; lng: number };

const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "";
const ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || "";

export const mapsConfigured = () => Boolean(TILE_URL);

export function defaultCenter(): { lat: number; lng: number; zoom: number } {
  const raw = process.env.NEXT_PUBLIC_MAP_DEFAULT_CENTER || "";
  const [lat, lng, zoom] = raw.split(",").map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat: lat!, lng: lng!, zoom: Number.isFinite(zoom) ? zoom! : 12 };
  return { lat: 20.5937, lng: 78.9629, zoom: 5 }; // India
}

function pinIcon(Leaf: typeof L, kind: "home" | "pro") {
  const html =
    kind === "home"
      ? `<span class="tt-pin tt-pin-home"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg></span>`
      : `<span class="tt-pin tt-pin-pro"><span class="tt-pin-pulse"></span><span class="tt-pin-dot"></span></span>`;
  return Leaf.divIcon({ html, className: "", iconSize: [36, 36], iconAnchor: kind === "home" ? [18, 34] : [18, 18] });
}

/**
 * Leaflet map. With onPick, the home pin is draggable and a tap moves it.
 * Renders nothing useful if no tile URL is configured (integration pending).
 */
export function MapView({
  home,
  pro,
  onPick,
  className,
  zoom = 16,
}: {
  home?: MapPoint | null;
  pro?: MapPoint | null;
  onPick?: (p: MapPoint) => void;
  className?: string;
  zoom?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const leaf = useRef<typeof L | null>(null);
  const homeMarker = useRef<L.Marker | null>(null);
  const proMarker = useRef<L.Marker | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!TILE_URL || !el.current) return;
    let cancelled = false;
    (async () => {
      const Leaf = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      leaf.current = Leaf;
      const c = home ?? pro ?? defaultCenter();
      const m = Leaf.map(el.current, { zoomControl: true, attributionControl: true }).setView([c.lat, c.lng], home || pro ? zoom : defaultCenter().zoom);
      Leaf.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(m);
      if (pickRef.current) {
        m.on("click", (e: L.LeafletMouseEvent) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      }
      map.current = m;
      sync();
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      homeMarker.current = null;
      proMarker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function sync() {
    const Leaf = leaf.current;
    const m = map.current;
    if (!Leaf || !m) return;
    if (home) {
      if (!homeMarker.current) {
        homeMarker.current = Leaf.marker([home.lat, home.lng], { icon: pinIcon(Leaf, "home"), draggable: !!pickRef.current, keyboard: true, title: "Address" }).addTo(m);
        homeMarker.current.on("dragend", () => {
          const p = homeMarker.current!.getLatLng();
          pickRef.current?.({ lat: p.lat, lng: p.lng });
        });
      } else homeMarker.current.setLatLng([home.lat, home.lng]);
    } else if (homeMarker.current) {
      homeMarker.current.remove();
      homeMarker.current = null;
    }
    if (pro) {
      if (!proMarker.current) proMarker.current = Leaf.marker([pro.lat, pro.lng], { icon: pinIcon(Leaf, "pro"), title: "Your Pro" }).addTo(m);
      else proMarker.current.setLatLng([pro.lat, pro.lng]);
    } else if (proMarker.current) {
      proMarker.current.remove();
      proMarker.current = null;
    }
    if (home && pro) m.fitBounds(Leaf.latLngBounds([home.lat, home.lng], [pro.lat, pro.lng]), { padding: [48, 48], maxZoom: 16 });
    else if (home && onPick) m.setView([home.lat, home.lng], Math.max(m.getZoom(), 15));
    else if (pro) m.panTo([pro.lat, pro.lng]);
  }

  useEffect(sync, [home?.lat, home?.lng, pro?.lat, pro?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!TILE_URL) return null;
  return <div ref={el} className={cn("z-0 overflow-hidden rounded-2xl border bg-muted", className ?? "h-64")} role="application" aria-label="Map" />;
}
