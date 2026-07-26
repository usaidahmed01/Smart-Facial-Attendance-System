export default function AppLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f4f4] p-5">
      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 animate-pulse items-center justify-center rounded-2xl bg-[#80161B] text-lg font-black text-white">
          SF
        </div>
        <p className="mt-5 text-sm font-black text-slate-700">
          Loading SmartFace…
        </p>
        <p className="mt-2 text-xs text-slate-400">
          Preparing the requested module
        </p>
      </div>
    </main>
  );
}
