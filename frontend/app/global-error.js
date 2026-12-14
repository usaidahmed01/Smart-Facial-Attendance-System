"use client";

import Logo from "./components/Logo";

export default function GlobalError({ reset }) {
  return (
    <html lang="en">
      <body className="m-0 font-sans text-slate-900">
        <main className="flex min-h-screen items-center justify-center p-5">
          <section className="w-full max-w-2xl rounded-[30px] border border-red-200 bg-white p-10 text-center shadow-xl">
            <Logo size={64} className="mx-auto drop-shadow-sm" />
            <h1 className="mt-6 text-3xl font-black">
              SmartFace needs to reload.
            </h1>
            <p className="mt-4 text-sm leading-7 text-slate-500">
              Something unexpected happened on this screen. Your saved
              attendance and student records are safe.
            </p>
            <button
              type="button"
              onClick={reset}
              className="mt-8 rounded-xl btn-primary px-5 py-3 text-sm font-black text-white"
            >
              Reload SmartFace
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
