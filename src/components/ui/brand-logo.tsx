import Image from "next/image";
import clsx from "clsx";
import { DASHBOARD_NAME } from "@/lib/brand";

/**
 * The NETS logo has a white wordmark, so it always sits on a dark-green tile (it would disappear on the light page).
 * The tile colour is fixed so the brand looks the same whatever accent colour a person picks.
 */
export function BrandLogo({ className, imageClassName, priority }: { className?: string; imageClassName?: string; priority?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center justify-center rounded-3xl bg-[#072b1c]", className)}>
      <Image
        src="/nets-logo.png"
        alt={DASHBOARD_NAME}
        width={824}
        height={615}
        unoptimized
        priority={priority}
        className={clsx("h-auto w-full", imageClassName)}
      />
    </span>
  );
}
