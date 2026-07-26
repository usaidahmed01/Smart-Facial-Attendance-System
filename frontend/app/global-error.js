"use client";

export default function GlobalError({ reset }) {
  return (
    <html lang="en">
      <body className="m-0 bg-[#f7f4f4] font-sans text-slate-900">
        <main className="flex min-h-screen items-center justify-center p-5">
          <section className="w-full max-w-2xl rounded-[30px] border border-red-200 bg-white p-10 text-center shadow-xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#80161B] text-2xl font-black text-white">
              SF
            </div>
            <h1 className="mt-6 text-3xl font-black">
              SmartFace encountered a critical interface error.
            </h1>
            <p className="mt-4 text-sm leading-7 text-slate-500">
              Restart the interface using the button below. Your
              PostgreSQL records are not changed by this screen.
            </p>
            <button
              type="button"
              onClick={reset}
              className="mt-8 rounded-xl bg-[#80161B] px-5 py-3 text-sm font-black text-white"
            >
              Restart Interface
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
