"use client";

import { useEffect, useState } from "react";
import { BellOff, BellRing, Share, X } from "lucide-react";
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

  const [checks, setChecks] = useState(0);
  useEffect(() => {
    let live = true;
    let status: PermissionStatus | undefined;
    const again = () => { if (live) setChecks((n) => n + 1); };
    // Someone who allows notifications in settings shouldn't have to reload.
    navigator.permissions?.query({ name: "notifications" }).then((p) => { if (live) { status = p; p.addEventListener("change", again); } }).catch(() => {});
    const set = (s: State) => { if (live) setState(s); };
    (async () => {
      if (!supported()) return set(/iPhone|iPad/.test(navigator.userAgent) ? "install" : "unsupported");
      if (Notification.permission === "denied") return set("blocked");
      const s = Notification.permission === "granted" ? await current() : null;
      // Saving again moves the device to whoever is signed in now.
      set(s && (await save(s)).ok ? "on" : "off");
    })().catch(() => set("off"));
    return () => { live = false; status?.removeEventListener("change", again); };
  }, [checks]);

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
  return { state, busy, turnOn, turnOff, recheck: () => setChecks((n) => n + 1) };
}

const HELP: Partial<Record<State, string>> = {
  install: "On iPhone, first tap Share, then Add to Home Screen. Open the app from there to turn on alerts.",
  blocked: "Notifications are currently disabled. Enable notifications in your browser or device settings to receive booking updates.",
  unsupported: "This browser can't show notifications. Your updates are always on this site.",
};

const HIDDEN = "tt-alerts-hidden-until";
const HIDE_FOR = 14 * 86_400_000;

/** Asks where an alert matters. Once closed it stays away for two weeks, and it never says alerts are on when they aren't. */
export function PhoneAlertsPrompt({ text, className }: { text: string; className?: string }) {
  const { state, busy, turnOn, recheck } = usePhoneAlerts();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(Number(localStorage.getItem(HIDDEN) ?? 0) > Date.now()); } catch { setHidden(false); }
  }, []);
  if (hidden || (state !== "off" && state !== "install" && state !== "blocked")) return null;
  const close = () => {
    setHidden(true);
    try { localStorage.setItem(HIDDEN, String(Date.now() + HIDE_FOR)); } catch { /* it comes back next time */ }
  };
  const Mark = state === "install" ? Share : state === "blocked" ? BellOff : BellRing;
  return (
    <section className={cn("rounded-2xl bg-brand-spark/15 p-4", className)} aria-label="Notifications">
      <div className="flex items-start gap-3">
        <Mark className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden />
        <div className="min-w-0 flex-1 text-sm text-amber-950">
          <p>{state === "off" ? text : HELP[state]}</p>
          {state === "blocked" && <p className="mt-1">On most phones: tap the icon next to the web address, then Permissions, then Notifications. Your booking is always up to date on this page.</p>}
          {state === "off" && <Button size="sm" className="mt-3" loading={busy} onClick={turnOn}>Enable notifications</Button>}
          {state === "blocked" && <Button size="sm" variant="outline" className="mt-3" onClick={recheck}>I&apos;ve enabled them</Button>}
        </div>
        <button type="button" onClick={close} aria-label="Not now" className="-mr-1.5 -mt-1.5 rounded-full p-2 text-amber-900 hover:bg-amber-900/10"><X className="h-4 w-4" /></button>
      </div>
    </section>
  );
}

/** The on/off setting, for account pages. */
export function PhoneAlertsSetting() {
  const { state, busy, turnOn, turnOff } = usePhoneAlerts();
  return (
    <label className="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3 text-sm">
      <span>
        <span className="block font-medium">Notifications on this device</span>
        <span className="block text-muted-foreground">{HELP[state] ?? "Get alerts on this phone even when the app is closed."}</span>
      </span>
      <Switch aria-label="Notifications on this device" checked={state === "on"} disabled={busy || !["on", "off"].includes(state)} onCheckedChange={(v) => (v ? turnOn() : turnOff())} />
    </label>
  );
}
