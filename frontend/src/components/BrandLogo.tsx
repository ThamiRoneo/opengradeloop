import Link from "next/link";

export const BRAND_NAME = "opengradeloop";

/**
 * The product mark: a violet loop that closes with an arrow head (the "loop"
 * in the name), set beside the wordmark. The accent appears only here and on
 * the mastery bars; the rest of the chrome is ink.
 */
export default function BrandLogo({
  markClassName = "text-accent",
  compact = false,
}: {
  markClassName?: string;
  compact?: boolean;
}) {
  return (
    <Link
      href="/"
      className="inline-flex min-h-8 items-center gap-2.5"
      aria-label={`${BRAND_NAME} home`}
    >
      <BrandMark className={markClassName} />
      <span
        className={[
          "font-semibold tracking-[-0.02em] text-ink",
          compact ? "text-sm" : "text-base",
        ].join(" ")}
      >
        opengrade<span className="text-accent">loop</span>
      </span>
    </Link>
  );
}

function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 191,65 A 90,90 0 0,1 65,191 A 90,90 0 0,1 191,191"
        stroke="currentColor"
        strokeWidth="24"
        strokeLinecap="round"
      />
      <path d="M 191,191 L 175,175 L 191,175 Z" fill="currentColor" />
    </svg>
  );
}
