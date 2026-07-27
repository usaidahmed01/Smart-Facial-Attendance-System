"use client";

import Link from "next/link";
import { useAuth } from "../components/AuthProvider";

export default function ForbiddenPage() {
  const { user, logout } = useAuth();

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb] p-5">
      <section className="w-full max-w-2xl rounded-[30px] border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-300/40 md:p-12">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-2xl font-black text-amber-700">
          RO
        </div>
        <p className="mt-6 text-xs font-black uppercase tracking-[0.2em] text-[#9B2C31]">
          Read-Only Account
        </p>
        <h1 className="mt-3 text-3xl font-black">
          This module requires a Teacher account.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-slate-500">
          {user?.full_name || "This Viewer"} can review the student
          directory, attendance reports and analytics, but cannot use
          setup, face enrollment, recognition, liveness or live-session
          controls.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-[#80161B] px-5 py-3 text-sm font-bold text-white"
          >
            Back to Dashboard
          </Link>
          <Link
            href="/reports"
            className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700"
          >
            Open Reports
          </Link>
          <button
            type="button"
            onClick={logout}
            className="rounded-xl border border-red-200 px-5 py-3 text-sm font-bold text-red-600"
          >
            Sign Out
          </button>
        </div>
      </section>
    </main>
  );
}
