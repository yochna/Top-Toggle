"use client";

import { useEffect, useState } from "react";
import { BellRing, Share } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getPushKey, removePushDevice, savePushDevice } from "@/lib/actions/push";
import { cn } from "@/lib/utils";

type State = "loading" | "unsupported" | "install" | "blocked" | "off" | "on";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null;
const bytes = (k: string) => Uint8Array.from(atob(k.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function save(s: PushSubscription) {
  const j = s.toJSON();
  return savePushDevice({ endpoint: s.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth });
}

/** Stops alerts on this device, so the next person to use it doesn't get them. Call before signing out. */
export async function forgetThisDevice() {
  if (!supported()) return;
  const s = await current().catch(() => null);
  if (!s) return;
  await Promise.allSettled([removePushDevice(s.endpoint), s.unsubscribe()]);
}

function usePhoneAlerts() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const set = (s: State) => { if (live) setState(s); };
    (async () => {
      if (!supported()) return set(/iPhone|iPad/.test(navigator.userAgent) ? "install" : "unsupported");
      if (Notification.permission === "denied") return set("blocked");
      const s = Notification.permission === "granted" ? await current() : null;
      // Saving again moves the device to whoever is signed in now.
      set(s && (await save(s)).ok ? "on" : "off");
    })().catch(() => set("off"));
    return () => { live = false; };
  }, []);

  async function turnOn() {
    setBusy(true);
    try {
      // Ask first: browsers only allow the question straight after a tap.
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "blocked" : "off");
      const key = await getPushKey();
      if (!key) return void toast.error("Phone alerts aren't available yet. You'll still see alerts here.");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const options = { userVisibleOnly: true, applicationServerKey: bytes(key) };
      const s = await reg.pushManager.subscribe(options).catch(async () => {
        // An old subscription made with another key blocks a new one.
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        return reg.pushManager.subscribe(options);
      });
      const r = await save(s);
      if (!r.ok) return void toast.error(r.error);
      setState("on");
      toast.success("Alerts are on for this phone.");
    } catch {
      toast.error("Couldn't turn on alerts. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  async function turnOff() {
    setBusy(true);
    await forgetThisDevice().catch(() => {});
    setState("off");
    setBusy(false);
  }
  return { state, busy, turnOn, turnOff };
}

const HELP: Partial<Record<State, string>> = {
  install: "On iPhone, first tap Share, then Add to Home Screen. Open the app from there to turn on alerts.",
  blocked: "Alerts are blocked for this site. Allow notifications in your browser's site settings.",
  unsupported: "This browser can't show phone alerts. Try Chrome.",
};

/** Asks once, where an alert matters. Shows nothing when alerts are on or can't be turned on. */
export function PhoneAlertsPrompt({ text, className }: { text: string; className?: string }) {
  const { state, busy, turnOn } = usePhoneAlerts();
  if (state !== "off" && state !== "install") return null;
  return (
    <section className={cn("flex items-center gap-3 rounded-2xl bg-brand-spark/15 p-4", className)} aria-label="Phone alerts">
      {state === "install" ? <Share className="h-5 w-5 shrink-0 text-amber-800" aria-hidden /> : <BellRing className="h-5 w-5 shrink-0 text-amber-800" aria-hidden />}
      <p className="min-w-0 flex-1 text-sm text-amber-950">{state === "install" ? HELP.install : text}</p>
      {state === "off" && <Button size="sm" loading={busy} onClick={turnOn}>Turn on</Button>}
    </section>
  );
}

/** The on/off setting, for account pages. */
export function PhoneAlertsSetting() {
  const { state, busy, turnOn, turnOff } = usePhoneAlerts();
  return (
    <label className="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3 text-sm">
      <span>
        <span className="block font-medium">Phone alerts</span>
        <span className="block text-muted-foreground">{HELP[state] ?? "Get alerts on this phone even when the app is closed."}</span>
      </span>
      <Switch aria-label="Phone alerts" checked={state === "on"} disabled={busy || !["on", "off"].includes(state)} onCheckedChange={(v) => (v ? turnOn() : turnOff())} />
    </label>
  );
}
