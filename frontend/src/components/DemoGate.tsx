"use client";

import { useEffect, useState } from "react";
import { mintDemoToken } from "@/lib/demo";
import { DEMO_MODE_ENABLED } from "@/lib/api";

export default function DemoGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(!DEMO_MODE_ENABLED);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    // Demo minting is explicit opt-in (NEXT_PUBLIC_DEMO_MODE=true, aligned
    // with backend DEMO_MODE). Otherwise render immediately as Clerk auth.
    if (!DEMO_MODE_ENABLED) {
      return;
    }
    let active = true;
    void mintDemoToken().then((demo) => {
      if (!active) return;
      setDemoMode(Boolean(demo));
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-ground px-4">
        <div className="h-6 w-6 rounded-full border-2 border-line border-t-ink" aria-hidden="true" />
        <p className="text-sm text-muted">Opening your workspace…</p>
      </div>
    );
  }

  return (
    <>
      {demoMode && (
        <div
          role="status"
          className="border-b border-line bg-ink px-4 py-1.5 text-center text-xs font-medium text-surface"
        >
          Demo mode · sample progress
        </div>
      )}
      {children}
    </>
  );
}
