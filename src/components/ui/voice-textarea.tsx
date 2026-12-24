"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Result = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type Speech = typeof window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const PROBLEM: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser settings, or type instead.",
  "service-not-allowed": "Voice typing isn't available here. Please type instead.",
  "audio-capture": "No microphone was found. Please type instead.",
  network: "Voice typing needs the internet. Please type instead.",
  "no-speech": "We didn't hear anything. Tap the microphone and try again.",
};

/**
 * A text box you can also speak into. The browser turns speech into text; we
 * only ever receive the text in the box, which stays editable.
 */
export function VoiceTextarea({ value, onValue, className, maxLength, ...props }: Omit<React.ComponentProps<typeof Textarea>, "value" | "onChange"> & { value: string; onValue: (v: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const text = useRef(value);
  useEffect(() => { text.current = value; }, [value]);
  useEffect(() => {
    const w = window as Speech;
    setSupported(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => rec.current?.abort();
  }, []);

  function toggle() {
    if (listening) return rec.current?.stop();
    const w = window as Speech;
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Rec) return;
    const r = new Rec();
    r.lang = navigator.language || "en-IN";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      let heard = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) heard += e.results[i][0].transcript;
      heard = heard.trim();
      if (!heard) return;
      text.current = `${text.current}${text.current && !/\s$/.test(text.current) ? " " : ""}${heard}`.slice(0, maxLength ?? 2000);
      onValue(text.current);
    };
    r.onerror = (e) => { if (e.error !== "aborted") setNote(PROBLEM[e.error] ?? "Voice typing stopped. Try again, or type instead."); };
    r.onend = () => { setListening(false); rec.current = null; };
    setNote(null);
    try {
      r.start();
      rec.current = r;
      setListening(true);
    } catch {
      setNote("Voice typing couldn't start. Please type instead.");
    }
  }

  return (
    <div>
      <div className="relative">
        <Textarea {...props} maxLength={maxLength} value={value} onChange={(e) => onValue(e.target.value)} className={cn(supported && "pb-14", className)} />
        {supported && (
          <button type="button" onClick={toggle} aria-pressed={listening} aria-label={listening ? "Stop voice typing" : "Speak instead of typing"}
            className={cn("absolute bottom-2 right-2 inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25", listening ? "bg-red-600 text-white" : "bg-secondary text-brand-deep hover:bg-brand-mint")}>
            {listening ? <><Square className="h-4 w-4 fill-current" aria-hidden />Listening, tap to stop</> : <><Mic className="h-5 w-5" aria-hidden />Speak</>}
          </button>
        )}
      </div>
      <p role="status" className={cn("text-xs", note && "mt-1.5 text-amber-800")}>{note}</p>
    </div>
  );
}
