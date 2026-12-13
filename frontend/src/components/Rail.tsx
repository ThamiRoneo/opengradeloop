"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import BrandLogo from "@/components/BrandLogo";
import { NAV_GROUPS, NavIcon, isActive } from "@/components/nav";

/**
 * The labelled sidebar sits on the page ground with one hairline between it
 * and the canvas; no top bar on desktop. Nav rows are a 32px hit area on a
 * 34px pitch, and the active item is a neutral grey pill with its label
 * unchanged. On a phone it folds into a full-screen sheet.
 */
export default function Rail({
  open = false,
  onClose,
}: {
  open?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-ink/25 lg:hidden ${
          open ? "block" : "hidden"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={[
          "fixed inset-y-0 left-0 z-50 flex w-[var(--shell-rail-w)] flex-col border-r border-line bg-ground",
          "transition-transform duration-200 ease-[var(--ease-out-exp)] lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        ].join(" ")}
        aria-label="Primary"
      >
        <div className="flex h-14 items-center justify-between px-5">
          <BrandLogo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-active hover:text-ink lg:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          {NAV_GROUPS.map((group, index) => (
            <div key={group.label} className={index === 0 ? "" : "mt-7"}>
              <div className="px-3 pb-2 text-[13px] font-medium text-faint">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        aria-current={active ? "page" : undefined}
                        className={[
                          "flex h-8 items-center gap-2.5 rounded-md px-3 text-sm transition-colors",
                          active
                            ? "bg-active font-medium text-ink"
                            : "text-muted hover:bg-active/60 hover:text-ink",
                        ].join(" ")}
                      >
                        <NavIcon name={item.icon} />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-line px-4 py-4">
          <div className="flex items-center gap-3">
            <UserButton />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-ink">Your account</div>
              <div className="truncate text-[13px] text-faint">
                Progress saved as you go
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
