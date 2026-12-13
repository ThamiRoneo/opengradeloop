import type { ReactNode } from "react";

export type NavItem = {
  href: string;
  label: string;
  icon: NavIconName;
};

export type NavIconName =
  | "overview"
  | "practice"
  | "tutor"
  | "submit"
  | "submissions"
  | "mastery";

/** Navigation is other screens, grouped by what the learner is doing. */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Learn",
    items: [
      { href: "/dashboard", label: "Overview", icon: "overview" },
      { href: "/assess", label: "Practice", icon: "practice" },
      { href: "/tutor", label: "Tutor", icon: "tutor" },
    ],
  },
  {
    label: "Record",
    items: [
      { href: "/submit", label: "Submit work", icon: "submit" },
      { href: "/submissions", label: "Submissions", icon: "submissions" },
      { href: "/mastery", label: "Mastery", icon: "mastery" },
    ],
  },
];

const SCREEN_LABELS: Record<string, string> = {
  "/dashboard": "Overview",
  "/assess": "Practice",
  "/tutor": "Tutor",
  "/submit": "Submit work",
  "/submissions": "Submissions",
  "/mastery": "Mastery",
};

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function screenLabel(pathname: string): string {
  const match = Object.keys(SCREEN_LABELS).find((href) => isActive(pathname, href));
  return match ? SCREEN_LABELS[match] : "opengradeloop";
}

const PATHS: Record<NavIconName, ReactNode> = {
  overview: (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </>
  ),
  practice: (
    <>
      <path d="M3 4.5h5M3 8h5M3 11.5h3.5" />
      <path d="M10 9.5l1.4 1.4L14 8.3" />
    </>
  ),
  tutor: (
    <>
      <path d="M2.5 4.5A2 2 0 014.5 2.5h7a2 2 0 012 2v4a2 2 0 01-2 2H8l-3.4 3v-3h-.1a2 2 0 01-2-2z" />
    </>
  ),
  submit: (
    <>
      <path d="M8 10.5V2.5M5 5.5L8 2.5l3 3" />
      <path d="M2.5 10.5v1.5a1.5 1.5 0 001.5 1.5h8a1.5 1.5 0 001.5-1.5v-1.5" />
    </>
  ),
  submissions: (
    <>
      <path d="M4 1.5h8v13H4z" />
      <path d="M6.2 5h3.6M6.2 7.7h3.6M6.2 10.4h2.2" />
    </>
  ),
  mastery: (
    <>
      <path d="M2.5 13.5v-3M6 13.5v-6M9.5 13.5v-4M13 13.5v-9" />
      <path d="M2.5 13.5h11" />
    </>
  ),
};

/** 16px outline marks, one set, 1.5px stroke, currentColor. */
export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {PATHS[name]}
    </svg>
  );
}
