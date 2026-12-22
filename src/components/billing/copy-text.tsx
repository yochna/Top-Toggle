"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyText({ text, label }: { text: string; label: string }) {
  return (
    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={label}
      onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied."), () => toast.error("Couldn't copy. Press and hold the text instead."))}>
      <Copy />
    </Button>
  );
}
