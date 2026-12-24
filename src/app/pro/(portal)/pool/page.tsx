import { redirect } from "next/navigation";

/** Pros no longer pick jobs themselves. Older alerts still link here. */
export default function PoolPage() {
  redirect("/pro");
}
