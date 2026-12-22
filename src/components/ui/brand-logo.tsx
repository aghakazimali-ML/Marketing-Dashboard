import Image from "next/image";
import clsx from "clsx";
import { DASHBOARD_NAME } from "@/lib/brand";

/**
 * The NETS logo has a white wordmark, so it always sits on a dark-green tile (it would disappear on the light page).
 * The tile colour is fixed so the brand looks the same whatever accent colour a person picks.
 * The logo draws itself once and stays on the finished mark. It is an animated WebP because Safari and iOS
 * do not show transparency in WebM video. People who ask for reduced motion get the still PNG.
 */
export function BrandLogo({ className, imageClassName, priority }: { className?: string; imageClassName?: string; priority?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center justify-center rounded-3xl bg-[#072b1c]", className)}>
      <picture className="block w-full">
        <source media="(prefers-reduced-motion: reduce)" srcSet="/nets-logo.png" />
        <Image
          src="/nets-logo-animated.webp"
          alt={DASHBOARD_NAME}
          width={464}
          height={346}
          unoptimized
          priority={priority}
          className={clsx("h-auto w-full", imageClassName)}
        />
      </picture>
    </span>
  );
}
