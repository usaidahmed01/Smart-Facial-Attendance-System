import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f4f4] p-5">
      <section className="w-full max-w-2xl rounded-[30px] border border-slate-200 bg-white p-8 text-center shadow-xl shadow-red-950/10 md:p-12">
        <p className="text-7xl font-black text-[#80161B]">
          404
        </p>
        <p className="mt-5 text-xs font-black uppercase tracking-[0.2em] text-[#9B2C31]">
          Page Not Found
        </p>
        <h1 className="mt-3 text-3xl font-black">
          This SmartFace page does not exist.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-slate-500">
          The address may be outdated or the module may have been moved.
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex rounded-xl bg-[#80161B] px-5 py-3 text-sm font-black text-white"
        >
          Return to Dashboard
        </Link>
      </section>
    </main>
  );
}
