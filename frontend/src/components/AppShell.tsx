"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import Rail from "@/components/Rail";
import { screenLabel } from "@/components/nav";

/**
 * App canvas: a fixed labelled rail on desktop, a 48px bar with a menu sheet
 * on a phone. The canvas is fluid with one gutter and a 1240px ceiling.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-ground">
      <Rail open={open} onClose={() => setOpen(false)} />

      <div className="flex min-h-screen flex-col lg:pl-[var(--shell-rail-w)]">
        <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-line bg-surface px-5 lg:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open navigation"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-active hover:text-ink"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
            <span className="text-sm font-medium text-ink">{screenLabel(pathname)}</span>
          </div>
          <UserButton />
        </header>

        <main className="mx-auto w-full max-w-[1240px] flex-1 px-5 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
