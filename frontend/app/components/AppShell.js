"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "./AuthProvider";
import Logo from "./Logo";

const ICONS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  camera:
    "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zm8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  users:
    "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm13 9v-1a4 4 0 0 0-3-3.87M16 4.13a3 3 0 0 1 0 5.75",
  report: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  book: "M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM18 20V8",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  key: "M15 7a4 4 0 1 1-3.87 5H8v3H5v3H2v-4l6.13-6.13A4 4 0 0 1 15 7z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.07-.4.1-.8.1-1.2z",
  shield: "M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6zM9 12l2 2 4-4",
  user: "M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  logout: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6 6 18",
};

const NAVIGATION = [
  {
    title: "Daily work",
    items: [
      { label: "Overview", href: "/", icon: "home", roles: ["teacher", "viewer"], exact: true },
      { label: "Take Attendance", href: "/attendance-sessions", icon: "camera", roles: ["teacher"] },
      { label: "Students", href: "/students", icon: "users", roles: ["teacher", "viewer"] },
    ],
  },
  {
    title: "Records",
    items: [
      { label: "Reports", href: "/reports", icon: "report", roles: ["teacher", "viewer"] },
      { label: "Analytics", href: "/analytics", icon: "chart", roles: ["teacher", "viewer"] },
    ],
  },
  {
    title: "Setup",
    items: [
      { label: "Courses & Sections", href: "/academic", icon: "book", roles: ["teacher"] },
      { label: "User Accounts", href: "/users", icon: "key", roles: ["teacher"] },
    ],
  },
  {
    title: "Testing tools",
    items: [
      { label: "Face Recognition Test", href: "/recognition", icon: "scan", roles: ["teacher"] },
      { label: "Liveness Test", href: "/liveness", icon: "pulse", roles: ["teacher"] },
      { label: "Recognition Tuning", href: "/calibration", icon: "sliders", roles: ["teacher"] },
    ],
  },
  {
    title: "System",
    items: [
      { label: "Settings & Backups", href: "/system", icon: "gear", roles: ["teacher"] },
      { label: "System Health", href: "/diagnostics", icon: "shield", roles: ["teacher"] },
    ],
  },
];

const ROUTES_WITHOUT_SHELL = new Set(["/login"]);

function Icon({ name, className = "h-[18px] w-[18px]" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function isActive(pathname, item) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function initialsOf(name) {
  return (name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function SidebarContent({ pathname, user, onNavigate, logout }) {
  const groups = useMemo(
    () =>
      NAVIGATION.map((group) => ({
        ...group,
        items: group.items.filter((item) => item.roles.includes(user?.role)),
      })).filter((group) => group.items.length > 0),
    [user?.role],
  );

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-[#a3262c]/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-28 h-64 w-64 rounded-full bg-gold-400/10 blur-3xl"
      />

      <Link
        href="/"
        onClick={onNavigate}
        className="relative flex items-center gap-3 px-5 pb-4 pt-5"
      >
        <span className="rounded-[14px] p-[3px] ring-1 ring-white/15 bg-white/5">
          <Logo size={38} className="block shrink-0" />
        </span>
        <span>
          <span className="block font-display text-[17px] font-bold tracking-tight text-white">
            SmartFace
          </span>
          <span className="block text-[11px] font-medium text-white/45">
            Face-verified attendance
          </span>
        </span>
      </Link>

      <nav aria-label="Main" className="relative flex-1 overflow-y-auto px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {user
          ? groups.map((group) => (
              <div key={group.title} className="mt-3.5 first:mt-0">
                <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/30">
                  {group.title}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isActive(pathname, item);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={active ? "page" : undefined}
                          className={`group relative flex items-center gap-3 rounded-xl px-3 py-[7px] text-[13.5px] font-semibold transition-all duration-200 ${
                            active
                              ? "bg-gradient-to-r from-white/[0.14] to-white/[0.04] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]"
                              : "text-white/60 hover:bg-white/[0.06] hover:text-white"
                          }`}
                        >
                          {active ? (
                            <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-gold-400 shadow-[0_0_12px_rgb(242_193_78/0.8)]" />
                          ) : null}
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                              active
                                ? "bg-gold-400/15 text-gold-400"
                                : "text-white/50 group-hover:text-white/90"
                            }`}
                          >
                            <Icon name={item.icon} className="h-[17px] w-[17px]" />
                          </span>
                          <span className="truncate">{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          : Array.from({ length: 7 }).map((_, index) => (
              <div
                key={index}
                className="mx-3 mt-3 h-8 animate-pulse rounded-lg bg-white/5"
              />
            ))}
      </nav>

      <div className="relative m-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2">
        <Link
          href="/account"
          onClick={onNavigate}
          className={`flex items-center gap-3 rounded-xl p-2 transition ${
            pathname === "/account" ? "bg-white/10" : "hover:bg-white/[0.06]"
          }`}
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-500 text-xs font-black text-brand-900">
            {initialsOf(user?.full_name)}
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#1d0b0e] bg-emerald-400" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold text-white">
              {user?.full_name || "Loading..."}
            </span>
            <span className="block text-[11px] font-semibold capitalize text-white/45">
              {user?.role ? `${user.role} · My account` : ""}
            </span>
          </span>
        </Link>
        <button
          type="button"
          onClick={logout}
          className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-semibold text-white/50 transition hover:bg-white/[0.06] hover:text-white"
        >
          <Icon name="logout" />
          Sign out
        </button>
      </div>
    </div>
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    function onKey(event) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  if (ROUTES_WITHOUT_SHELL.has(pathname)) {
    return children;
  }

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold focus:text-[#80161B] focus:shadow"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[17rem] bg-[linear-gradient(180deg,#1d0b0e_0%,#250d11_55%,#1a0a0c_100%)] shadow-[6px_0_30px_-12px_rgb(42_7_9/0.6)] lg:block">
        <SidebarContent pathname={pathname} user={user} logout={logout} />
      </aside>

      <div className="sticky top-0 z-30 flex h-14 items-center justify-between bg-[#1d0b0e] px-4 lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          className="rounded-lg p-2 text-white/80 hover:bg-white/10"
        >
          <Icon name="menu" className="h-5 w-5" />
        </button>
        <Link href="/" className="flex items-center gap-2">
          <Logo size={30} className="shrink-0" />
          <span className="font-display font-bold text-white">SmartFace</span>
        </Link>
        <span className="w-9" />
      </div>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[linear-gradient(180deg,#1d0b0e_0%,#250d11_55%,#1a0a0c_100%)] shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-5 z-10 rounded-lg p-2 text-white/60 hover:bg-white/10"
            >
              <Icon name="close" className="h-5 w-5" />
            </button>
            <SidebarContent
              pathname={pathname}
              user={user}
              logout={logout}
              onNavigate={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div id="main-content" className="lg:pl-[17rem]">
        <div key={pathname} className="page-enter">
          {children}
        </div>
      </div>
    </div>
  );
}
