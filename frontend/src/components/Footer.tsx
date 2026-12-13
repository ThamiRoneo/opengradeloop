import Link from "next/link";
import BrandLogo, { BRAND_NAME } from "@/components/BrandLogo";

const PRODUCT_LINKS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/submit", label: "Submit work" },
  { href: "/mastery", label: "Mastery" },
  { href: "/assess", label: "Practice" },
  { href: "/tutor", label: "Tutor" },
];

const ACCOUNT_LINKS = [
  { href: "/sign-in", label: "Sign in" },
  { href: "/sign-up", label: "Create account" },
];

export default function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <BrandLogo />
            <p className="mt-3 max-w-sm text-sm leading-6 text-muted">
              AI-powered math tutoring for K-12 learners: rubric-grounded
              grading, curriculum mastery, adaptive practice and a Socratic
              tutor.
            </p>
          </div>
          <div>
            <h2 className="text-xs font-medium text-faint">Product</h2>
            <ul className="mt-2 space-y-0.5 text-sm">
              {PRODUCT_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-8 items-center text-muted hover:text-ink"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-medium text-faint">Account</h2>
            <ul className="mt-2 space-y-0.5 text-sm">
              {ACCOUNT_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-8 items-center text-muted hover:text-ink"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-rule pt-6 text-xs text-faint sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {BRAND_NAME}. All rights reserved.</p>
          <p>Built for K-12 learners.</p>
        </div>
      </div>
    </footer>
  );
}
