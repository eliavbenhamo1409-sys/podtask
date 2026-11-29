"use client";

import Image from "next/image";
import { useTheme } from "@/components/providers/theme-provider";
import { cn } from "@/lib/utils";

const ICON_SRC = "/podtask-icon.png";
// Ocean skin: the new mark, a document with the yellow check.
const MARK_SRC = "/podtask-mark.svg";

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 40, className }: BrandMarkProps) {
  const { theme, skin } = useTheme();
  if (skin === "ocean") return <Wordmark size={size} className={className} src={MARK_SRC} />;
  if (theme === "forest") return <Wordmark size={size} className={className} src={ICON_SRC} />;
  // Classic: the app icon, inset in the same size x size box the old square
  // logo used, so no call site shifts. The old art was mostly white space;
  // a full-bleed tile at full size would read much heavier.
  const tile = Math.round(size * 0.74);
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <Image src={ICON_SRC} alt="Podtask" width={tile} height={tile} priority />
    </span>
  );
}

/** Typeset logo: the app icon followed by "Podtask" (forest theme).
 *  `size` keeps the same meaning as the square classic logo, so every call
 *  site scales sensibly: 56 in the top bar reads as ~28px type. The icon is
 *  sized in em, so the per-screen font-size overrides scale it too. */
function Wordmark({ size, className, src }: { size: number; className?: string; src: string }) {
  const fontSize = Math.max(20, Math.round(size * 0.5));
  return (
    <span
      className={cn("wordmark", className)}
      style={{ "--wm-size": `${fontSize}px` } as React.CSSProperties}
      dir="ltr"
      role="img"
      aria-label="Podtask"
    >
      <Image
        src={src}
        alt=""
        aria-hidden
        width={64}
        height={64}
        priority
        unoptimized={src.endsWith(".svg")}
        className="wordmark-icon"
      />
      <span className="wordmark-text" aria-hidden>
        Podtask
      </span>
    </span>
  );
}
