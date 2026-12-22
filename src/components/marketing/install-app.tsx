"use client";

import { Download, Share } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInstallPrompt } from "@/components/pwa/use-install-prompt";

/** The site installs from the browser; there is no app store listing. */
export function InstallApp() {
  const install = useInstallPrompt();
  if (install.canInstall) return <Button size="lg" variant="secondary" onClick={() => install.prompt()}><Download />Install the app</Button>;
  return <p className="flex max-w-[38ch] items-start gap-2.5 text-sm text-white/75"><Share className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Keep it on your phone: open your browser&apos;s menu and choose Add to Home Screen.</p>;
}
