/** Three or four short lines for someone on their first job. */
export function HowItWorks({ steps }: { steps: string[] }) {
  return (
    <section>
      <h2 className="mb-3 font-display text-lg font-bold">How it works</h2>
      <ol className="space-y-3 rounded-2xl border bg-card p-4">
        {steps.map((s, i) => (
          <li key={s} className="flex items-start gap-3 text-[15px]">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground" aria-hidden>{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
