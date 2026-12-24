const LABEL: Record<string, string> = { before: "Before", after: "After", issue: "Problem" };

export function PhotoGrid({ photos, labels }: { photos: { id: string; kind: string; url: string | null }[]; labels?: boolean }) {
  const shown = photos.filter((p) => p.url);
  if (!shown.length) return <p className="text-sm text-muted-foreground">No photos yet.</p>;
  return (
    <div className="grid grid-cols-3 gap-2">
      {shown.map((p) => (
        <a key={p.id} href={p.url!} target="_blank" rel="noreferrer" className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url!} alt={`${LABEL[p.kind] ?? ""} photo`} loading="lazy" className="h-full w-full object-cover" />
          {labels && <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px] text-white">{LABEL[p.kind]}</span>}
        </a>
      ))}
    </div>
  );
}
