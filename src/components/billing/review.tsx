"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAction } from "@/lib/use-action";
import { submitReview } from "@/lib/actions/billing";

export function Stars({ rating, size = "h-4 w-4" }: { rating: number; size?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn(size, n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />)}
    </span>
  );
}

export function ReviewForm({ bookingId }: { bookingId: string }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const { pending, run } = useAction();
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">How did it go?</h2>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="p-1">
            <Star className={cn("h-8 w-8", n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />
          </button>
        ))}
      </div>
      {rating > 0 && (
        <div className="mt-3 space-y-3">
          <Textarea rows={2} aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} placeholder={rating <= 2 ? "What went wrong?" : "Anything to add? (optional)"} />
          <Button loading={pending} onClick={() => run(() => submitReview({ bookingId, rating, comment }))}>Submit rating</Button>
        </div>
      )}
    </section>
  );
}
