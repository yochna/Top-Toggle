"use client";

import React, { useState } from "react";
import { Star, MessageSquare, X } from "lucide-react";
import { SITE_CONFIG } from "@/config/site";

export function ReviewPrompt({ jobId, societyName, service }: { jobId: string; societyName: string; service: string }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [open, setOpen] = useState(false);
  const clean = SITE_CONFIG.WHATSAPP_NUMBER.replace(/[^0-9]/g, "");

  const href = `https://wa.me/${clean}?text=${encodeURIComponent(
    `Hi Tap & Toggle! Review for Ticket #${jobId.slice(0,8)} (${service}, ${societyName})\nRating: ${rating}/5\nFeedback: ${comment || "-"}`
  )}`;

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold border border-amber-300">
        <Star className="w-4 h-4 fill-amber-400 text-amber-500" /> Rate this service
      </button>
    );
  }

  return (
    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-amber-950">Rate your experience</p>
        <button onClick={() => setOpen(false)} className="text-amber-700 hover:text-amber-900"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex items-center gap-1">
        {[1,2,3,4,5].map((n) => (
          <button key={n} type="button" onClick={() => setRating(n)} className="p-0.5">
            <Star className={`w-6 h-6 ${rating >= n ? "fill-amber-400 text-amber-500" : "text-amber-300"}`} />
          </button>
        ))}
        <span className="ml-2 text-xs text-amber-800">{rating ? `${rating}/5` : "Select rating"}</span>
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={2}
        placeholder="What went well? Anything we should improve?"
        className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs text-brand-grey-800"
      />
      <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold ${rating ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-brand-grey-200 text-brand-grey-500 pointer-events-none"}`}>
        <MessageSquare className="w-4 h-4" /> Send Review on WhatsApp
      </a>
      <p className="text-[11px] text-amber-800">Reviews are sent to dispatch on WhatsApp (fastest for now). We can store them in-app next.</p>
    </div>
  );
}
