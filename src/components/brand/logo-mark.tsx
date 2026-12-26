import { cn } from "@/lib/cn";

/** The Pharma Logics mark: a P on a capsule. "light" is for coloured bars. The files for print and other uses are in public/brand. */
export function LogoMark({ tone = "brand", className }: { tone?: "brand" | "light"; className?: string }) {
  const [tile, letter, capsule] = tone === "light" ? ["#ffffff", "#12468a", "#2563eb"] : ["#12468a", "#ffffff", "#7dd3fc"];
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="64" height="64" rx="14" fill={tile} />
      <g fill="none" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 37V16H33.5a9.5 9.5 0 0 1 0 19H31" stroke={letter} />
        <path d="M22 49.5H43" stroke={capsule} />
      </g>
    </svg>
  );
}
