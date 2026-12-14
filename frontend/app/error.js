"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function RouteError({ error, reset }) {
  useEffect(() => {
    console.error("SmartFace route error:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <section className="w-full max-w-2xl rounded-[30px] border border-red-200 bg-white p-8 text-center shadow-xl shadow-red-950/10 md:p-12">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-100 text-2xl font-black text-[#80161B]">
          !
        </div>
        <p className="mt-6 text-xs font-black uppercase tracking-[0.2em] text-[#9B2C31]">
          Something went wrong
        </p>
        <h1 className="mt-3 text-3xl font-black">
          This page could not finish loading.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-slate-500">
          Your saved data is safe. Try again, and if the problem continues,
          go back to the dashboard and reopen this page.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl btn-primary px-5 py-3 text-sm font-black text-white"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-black text-slate-700"
          >
            Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
