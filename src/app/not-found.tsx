import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-16 text-center">
      <h1 className="font-display text-2xl font-bold">We can&apos;t find that page</h1>
      <p className="text-sm text-muted-foreground">The link may be old, or it belongs to another account.</p>
      <Button asChild size="lg"><Link href="/go">Go to my home page</Link></Button>
    </div>
  );
}
