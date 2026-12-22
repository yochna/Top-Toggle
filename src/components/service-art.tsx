import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** Pictures by catalogue icon, so a service that staff add or rename gets the right one. */
const ART: Record<string, { file: string; w: number; h: number; hangs?: boolean; sits?: boolean }> = {
  zap: { file: "electrician", w: 201, h: 229, hangs: true },
  droplets: { file: "plumber", w: 213, h: 214 },
  "air-vent": { file: "ac", w: 400, h: 160 },
  "washing-machine": { file: "appliance", w: 261, h: 232, sits: true },
  "paint-roller": { file: "painting", w: 220, h: 216, sits: true },
};

/** A service's picture, or its icon when there is no picture. The parent sets the size. */
export function ServiceArt({ icon, className }: { icon: string; className?: string }) {
  const a = ART[icon];
  return (
    <span className={cn("relative flex justify-center overflow-hidden bg-gradient-to-br from-brand-mint to-[#c4e6d5]", a?.hangs ? "items-start" : a?.sits ? "items-end" : "items-center", className)}>
      {a ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/images/service-${a.file}.webp`} width={a.w} height={a.h} alt="" loading="lazy" className={cn("w-auto max-w-[80%] object-contain drop-shadow-[0_14px_14px_rgba(10,79,57,.22)] transition-transform duration-500 group-hover:scale-[1.05]", a.hangs ? "h-[88%] origin-top" : a.sits ? "h-[82%] origin-bottom" : "h-[72%]")} />
      ) : <Icon name={icon} className="h-1/2 w-1/2 text-brand-deep" />}
    </span>
  );
}
