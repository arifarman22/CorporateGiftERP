import { ImageOff } from "lucide-react";
import { cn } from "@/lib/cn";

/** Catalogue photo, or a placeholder when the product has none. */
export function ProductPhoto({ src, name, className }: { src: string | null | undefined; name: string; className?: string }) {
  const box = cn("shrink-0 rounded border border-line bg-control", className);
  if (!src) {
    return (
      <span className={cn(box, "inline-flex items-center justify-center text-ink-faint")} title="No photo">
        <ImageOff aria-hidden="true" className="size-4" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- private uploads and outside links; the image optimizer can fetch neither
  return <img src={src} alt={name} loading="lazy" className={cn(box, "object-cover")} />;
}
