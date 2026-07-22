"use client";

import { useEffect } from "react";

const styles = {
  success: {
    wrapper: "border-emerald-200 bg-emerald-50 text-emerald-900",
    icon: "bg-emerald-100 text-emerald-700",
    symbol: "✓",
    title: "Success",
  },
  error: {
    wrapper: "border-red-200 bg-red-50 text-red-900",
    icon: "bg-red-100 text-red-700",
    symbol: "!",
    title: "Action failed",
  },
  warning: {
    wrapper: "border-amber-200 bg-amber-50 text-amber-900",
    icon: "bg-amber-100 text-amber-700",
    symbol: "!",
    title: "Please review",
  },
  info: {
    wrapper: "border-cyan-200 bg-cyan-50 text-cyan-900",
    icon: "bg-cyan-100 text-cyan-700",
    symbol: "i",
    title: "Information",
  },
};

export default function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) {
      return undefined;
    }

    const timeout = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(timeout);
  }, [toast, onClose]);

  if (!toast) {
    return null;
  }

  const appearance = styles[toast.type] || styles.info;

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[100] w-[calc(100%-2rem)] max-w-md sm:right-6 sm:top-6">
      <div
        role="alert"
        aria-live="assertive"
        className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-2xl shadow-slate-900/10 ${appearance.wrapper}`}
      >
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black ${appearance.icon}`}
        >
          {appearance.symbol}
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{toast.title || appearance.title}</p>
          <p className="mt-1 break-words text-sm leading-6 opacity-80">
            {toast.message}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close notification"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg leading-none opacity-60 transition hover:bg-black/5 hover:opacity-100"
        >
          ×
        </button>
      </div>
    </div>
  );
}
