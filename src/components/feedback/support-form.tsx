"use client";

import { useRouter } from "next/navigation";
import { FeedbackForm } from "./feedback-form";

/** Refreshes the list under it once a request is saved. */
export function SupportForm() {
  const router = useRouter();
  return <FeedbackForm kinds={["support", "problem", "suggestion"]} member onSent={() => router.refresh()} />;
}
