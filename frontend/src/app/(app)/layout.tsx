import { auth } from "@clerk/nextjs/server";
import AppShell from "@/components/AppShell";
import DemoGate from "@/components/DemoGate";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Protect every (app) route with Clerk, unless explicit demo mode is on
  // (NEXT_PUBLIC_DEMO_MODE=true, aligned with backend DEMO_MODE).
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    await auth.protect();
  }
  return (
    <DemoGate>
      <AppShell>{children}</AppShell>
    </DemoGate>
  );
}
