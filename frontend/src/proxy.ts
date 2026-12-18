import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const withClerk = clerkMiddleware();

// Enables Clerk auth context for auth.protect() in server components
// (see src/app/(app)/layout.tsx). Route protection lives in the layout,
// not here, so new (app) routes are covered automatically.
//
// Demo mode (NEXT_PUBLIC_DEMO_MODE=true) bypasses Clerk entirely: the
// E2E suite and local demo runs have no Clerk session (and no valid
// secret key), and clerkMiddleware would 500 every request trying to
// verify one. Likewise, without CLERK_SECRET_KEY configured we let
// public pages render; protected (app) routes will error until the
// secret key is set (see frontend/README.md).
export default function proxy(...args: Parameters<typeof withClerk>) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") {
    return NextResponse.next();
  }
  if (!process.env.CLERK_SECRET_KEY) {
    return NextResponse.next();
  }
  return withClerk(...args);
}

export const config = {
  matcher: [
    // Clerk proxy routes (required when Clerk uses a proxied frontend API).
    "/__clerk(.*)",
    // Skip Next.js internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|txt|xml|json|webmanifest)$).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
