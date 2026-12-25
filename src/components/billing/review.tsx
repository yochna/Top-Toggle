"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { VoiceTextarea } from "@/components/ui/voice-textarea";
import { cn } from "@/lib/utils";
import { useAction } from "@/lib/use-action";
import { submitReview } from "@/lib/actions/billing";
import { LOW_RATING } from "@/lib/bookings";

export function Stars({ rating, size = "h-4 w-4" }: { rating: number; size?: string }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn(size, n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />)}
    </span>
  );
}

export function ReviewForm({ bookingId, title = "How was your visit?", children }: { bookingId: string; title?: string; children?: React.ReactNode }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const { pending, run } = useAction();
  const low = rating > 0 && rating <= LOW_RATING;
  const enough = !low || comment.trim().length >= 10;
  return (
    <section className="rounded-2xl border-2 border-brand-spark bg-card p-5" aria-label="Rate this visit">
      <h2 className="font-display text-xl font-bold tracking-[-0.01em]">{title}</h2>
      <div className="mt-1 text-sm text-muted-foreground">{children ?? "Every finished visit needs a rating. You can book again any time, but your next visit is confirmed only after this one is rated."}</div>
      <div className="mt-3 flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="rounded-lg p-1.5">
            <Star className={cn("h-9 w-9", n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />
          </button>
        ))}
      </div>
      {rating > 0 && (
        <div className="mt-4 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="review-comment">{low ? "What went wrong?" : "Anything to add? (optional)"}</Label>
            <VoiceTextarea id="review-comment" rows={3} value={comment} onValue={setComment} maxLength={1000} required={low} placeholder={low ? "e.g. The tap still drips at night" : ""} />
            {low && <p className="text-xs text-muted-foreground">Please tell us in at least 10 characters. Our team reads every low rating.</p>}
          </div>
          <Button size="lg" className="w-full sm:w-auto" loading={pending} disabled={!enough} onClick={() => run(() => submitReview({ bookingId, rating, comment }))}>Submit rating</Button>
        </div>
      )}
    </section>
  );
}
