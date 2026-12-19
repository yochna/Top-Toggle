"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Star, X, Heart } from "lucide-react";
import { fetchJobReviewAction, submitJobReviewAction, JobReviewState } from "@/app/actions/reviewActions";
import { REVIEW_TAGS_NEGATIVE, REVIEW_TAGS_POSITIVE } from "@/lib/reviews";

const LABELS = ["", "Poor", "Below average", "Okay", "Good", "Excellent"];

function Stars({
  value,
  onChange,
  size = "lg",
  readOnly = false,
}: {
  value: number;
  onChange?: (v: number) => void;
  size?: "sm" | "lg";
  readOnly?: boolean;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const cls = size === "lg" ? "w-10 h-10" : "w-5 h-5";
  return (
    <div className="flex items-center justify-center gap-1.5" role={readOnly ? "img" : "radiogroup"} aria-label={`Rating: ${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={readOnly}
          role={readOnly ? undefined : "radio"}
          aria-checked={readOnly ? undefined : value === n}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          onClick={() => onChange?.(n)}
          onMouseEnter={() => !readOnly && setHover(n)}
          onMouseLeave={() => setHover(0)}
          className={`transition-transform ${readOnly ? "cursor-default" : "hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"}`}
        >
          <Star className={`${cls} ${n <= shown ? "fill-amber-400 text-amber-400" : "text-brand-grey-300"}`} />
        </button>
      ))}
    </div>
  );
}

/**
 * After the technician has finished, asks the customer to rate the visit.
 * Shows once as a popout (dismissible) and stays available as a card on the page.
 */
export default function ReviewPrompt({ jobId }: { jobId: string }) {
  const [state, setState] = useState<JobReviewState | null>(null);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  const autoOpened = useRef(false);

  const dismissKey = `tt_review_dismissed_${jobId}`;

  const load = useCallback(async () => {
    const res = await fetchJobReviewAction(jobId);
    if (res.success && res.state) setState(res.state);
  }, [jobId]);

  useEffect(() => {
    load();
  }, [load]);

  // Pop out once when the visit is finished and not yet reviewed (unless dismissed before).
  useEffect(() => {
    if (!state?.eligible || state.review || autoOpened.current) return;
    autoOpened.current = true;
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(dismissKey) === "1";
    } catch {
      /* storage unavailable: just show it */
    }
    if (!dismissed) setOpen(true);
  }, [state, dismissKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    setOpen(false);
    try {
      sessionStorage.setItem(dismissKey, "1");
    } catch {
      /* ignore */
    }
  };

  const toggleTag = (t: string) =>
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : prev.length >= 5 ? prev : [...prev, t]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating < 1) {
      setError("Tap a star to rate your visit.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await submitJobReviewAction(jobId, rating, tags, comment);
    setBusy(false);
    if (res.success) {
      setThanks(true);
      load();
    } else {
      setError(res.error || "Couldn't save your review. Please try again.");
    }
  };

  if (!state || !state.eligible) return null;
  const proName = state.proName || "your technician";
  const suggestedTags = rating >= 4 ? REVIEW_TAGS_POSITIVE : rating >= 1 ? REVIEW_TAGS_NEGATIVE : [];

  // ---- Already reviewed: small confirmation card ----
  if (state.review && !thanks) {
    return (
      <section className="bg-white rounded-3xl p-5 border border-brand-grey-200 shadow-sm flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-extrabold text-brand-grey-900">Thanks for rating {proName}</h3>
          <p className="text-xs text-brand-grey-500 mt-0.5">Your feedback helps us send the best technicians.</p>
        </div>
        <Stars value={state.review.rating} readOnly size="sm" />
      </section>
    );
  }

  const form = thanks ? (
    <div className="text-center space-y-3 py-4">
      <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
        <Heart className="w-7 h-7 fill-emerald-500 text-emerald-500" />
      </div>
      <h3 className="text-lg font-extrabold text-brand-grey-900">Thank you!</h3>
      <p className="text-sm text-brand-grey-600">Your review helps your neighbours choose with confidence.</p>
      <button type="button" onClick={() => setOpen(false)} className="mt-2 rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 text-white text-sm font-bold px-6 py-2.5">
        Close
      </button>
    </div>
  ) : (
    <form onSubmit={submit} className="space-y-5">
      <div className="text-center space-y-1">
        <h3 id="review-title" className="text-lg font-extrabold text-brand-grey-900">
          How was your visit with {proName}?
        </h3>
        <p className="text-xs text-brand-grey-500">Takes about 10 seconds.</p>
      </div>

      <div className="space-y-1.5">
        <Stars value={rating} onChange={setRating} />
        <p className="text-center text-xs font-semibold text-brand-grey-600 h-4">{LABELS[rating]}</p>
      </div>

      {suggestedTags.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {suggestedTags.map((t) => {
            const on = tags.includes(t);
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleTag(t)}
                aria-pressed={on}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                  on ? "bg-brand-teal-700 text-white border-brand-teal-700" : "bg-white text-brand-grey-700 border-brand-grey-300 hover:border-brand-teal-500"
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>
      )}

      <div>
        <label htmlFor="review-comment" className="sr-only">
          Add a comment (optional)
        </label>
        <textarea
          id="review-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Anything else you'd like to tell us? (optional)"
          className="w-full rounded-xl border border-brand-grey-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-teal-500 resize-none"
        />
      </div>

      {error && (
        <p className="text-xs text-red-600 text-center" role="alert">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={close} className="flex-1 rounded-xl border border-brand-grey-300 text-brand-grey-700 text-sm font-semibold py-3 hover:bg-brand-grey-50">
          Maybe later
        </button>
        <button type="submit" disabled={busy} className="flex-[2] rounded-xl bg-brand-teal-700 hover:bg-brand-teal-800 disabled:opacity-60 text-white text-sm font-bold py-3">
          {busy ? "Submitting…" : "Submit review"}
        </button>
      </div>
    </form>
  );

  return (
    <>
      {/* Inline card (stays on the page after the popout is dismissed) */}
      {!thanks && (
        <section className="bg-white rounded-3xl p-5 sm:p-6 border border-amber-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-extrabold text-brand-grey-900 flex items-center gap-1.5">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span>Rate your visit with {proName}</span>
            </h3>
            <p className="text-xs text-brand-grey-500 mt-1">Your feedback helps us send the best technicians.</p>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold px-5 py-2.5">
            Leave a review
          </button>
        </section>
      )}

      {/* Popout */}
      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-brand-grey-950/60 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && !thanks && close()}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="review-title" className="relative w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 sm:p-7 max-h-[92vh] overflow-y-auto">
            {!thanks && (
              <button type="button" onClick={close} aria-label="Close" className="absolute top-4 right-4 p-1.5 rounded-lg text-brand-grey-400 hover:text-brand-grey-700 hover:bg-brand-grey-100">
                <X className="w-5 h-5" />
              </button>
            )}
            {form}
          </div>
        </div>
      )}
    </>
  );
}
