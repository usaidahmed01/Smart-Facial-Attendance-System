import Logo from "./components/Logo";

export default function AppLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <div className="text-center">
        <Logo size={64} className="mx-auto animate-pulse drop-shadow-sm" />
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
