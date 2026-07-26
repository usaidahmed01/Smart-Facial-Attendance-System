"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useState,
} from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { apiFetch } from "../lib/api";

const statusStyles = {
  ready: {
    label: "Ready",
    badge: "bg-emerald-100 text-emerald-700",
    border: "border-emerald-200",
    icon: "✓",
  },
  warning: {
    label: "Warning",
    badge: "bg-amber-100 text-amber-700",
    border: "border-amber-200",
    icon: "!",
  },
  error: {
    label: "Error",
    badge: "bg-red-100 text-red-700",
    border: "border-red-200",
    icon: "×",
  },
};

export default function DiagnosticsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);

    try {
      const response = await apiFetch(
        "/api/diagnostics/overview",
        { cache: "no-store" },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail ||
            "QA diagnostics could not be loaded.",
        );
      }

      setData(payload);
    } catch (error) {
      setToast({
        type: "error",
        title: "Diagnostics unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const overall = statusStyles[data?.status] ||
    statusStyles.warning;

  return (
    <main className="min-h-screen bg-[#f7f4f4] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="relative z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
              Preflight Quality Check
            </p>
            <h1 className="mt-1 text-xl font-black">
              SmartFace QA Diagnostics
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/system"
              className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 sm:inline-flex"
            >
              System Center
            </Link>
            <Link
              href="/"
              className="hidden rounded-xl bg-[#80161B] px-4 py-2.5 text-sm font-bold text-white sm:inline-flex"
            >
              Dashboard
            </Link>
            <UserMenu compact />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[30px] bg-[#80161B] p-7 text-white shadow-xl shadow-red-950/15 md:p-9">
          <div className="grid gap-7 lg:grid-cols-[1.25fr_0.75fr] lg:items-end">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.22em] text-red-100">
                Whole-System Readiness
              </p>
              <h2 className="mt-4 max-w-4xl text-3xl font-black leading-tight md:text-5xl">
                Verify the project foundation before full scenario testing.
              </h2>
              <p className="mt-5 max-w-3xl text-sm leading-7 text-red-50/90">
                This page checks the database, imported tables, AI model
                files, liveness assets, authentication configuration and
                writable storage locations.
              </p>
            </div>

            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
              <p className="text-xs font-black uppercase tracking-[0.15em] text-red-100">
                Current Result
              </p>
              <div className="mt-3 flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-2xl font-black text-[#80161B]">
                  {overall.icon}
                </span>
                <div>
                  <p className="text-3xl font-black">
                    {overall.label}
                  </p>
                  <p className="mt-1 text-xs text-red-50/80">
                    {data?.generated_at
                      ? new Date(
                          data.generated_at,
                        ).toLocaleString()
                      : "Waiting for diagnostics"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {loading ? (
          <section className="mt-6 rounded-[24px] border border-slate-200 bg-white p-14 text-center text-sm font-bold text-slate-500">
            Running SmartFace diagnostics…
          </section>
        ) : null}

        {!loading && data ? (
          <>
            <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricCard
                label="Checks"
                value={data.summary.total_checks}
              />
              <MetricCard
                label="Ready"
                value={data.summary.ready}
                tone="success"
              />
              <MetricCard
                label="Warnings"
                value={data.summary.warnings}
                tone="warning"
              />
              <MetricCard
                label="Errors"
                value={data.summary.errors}
                tone="danger"
              />
              <MetricCard
                label="Critical"
                value={data.summary.critical_errors}
                tone="danger"
              />
            </section>

            <section className="mt-6 grid gap-4 lg:grid-cols-2">
              {data.checks.map((check) => (
                <DiagnosticCard
                  key={check.key}
                  check={check}
                />
              ))}
            </section>

            <section className="mt-6 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                  Runtime
                </p>
                <h3 className="mt-2 text-2xl font-black">
                  Backend environment
                </h3>
                <div className="mt-5 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                  <RuntimeRow
                    label="Python"
                    value={data.runtime.python_version}
                  />
                  <RuntimeRow
                    label="Platform"
                    value={data.runtime.platform}
                  />
                  <RuntimeRow
                    label="Backend root"
                    value={data.runtime.backend_root}
                    wide
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={loadDiagnostics}
                className="rounded-xl bg-[#80161B] px-5 py-3 text-sm font-black text-white transition hover:bg-[#5A0F13]"
              >
                Run Diagnostics Again
              </button>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}

function DiagnosticCard({ check }) {
  const meta = statusStyles[check.status] ||
    statusStyles.warning;

  return (
    <article
      className={`rounded-[24px] border bg-white p-6 shadow-sm ${meta.border}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-black ${meta.badge}`}
          >
            {meta.icon}
          </span>
          <div>
            <h3 className="text-lg font-black">
              {check.label}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {check.message}
            </p>
          </div>
        </div>

        <span
          className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${meta.badge}`}
        >
          {meta.label}
        </span>
      </div>

      {Object.keys(check.details || {}).length ? (
        <details className="mt-5 rounded-xl bg-slate-50 p-4">
          <summary className="cursor-pointer text-xs font-black uppercase tracking-wide text-[#80161B]">
            Technical details
          </summary>
          <pre className="mt-3 overflow-x-auto whitespace-pre-wrap text-xs leading-5 text-slate-600">
            {JSON.stringify(check.details, null, 2)}
          </pre>
        </details>
      ) : null}
    </article>
  );
}

function MetricCard({ label, value, tone = "default" }) {
  const toneClass =
    tone === "success"
      ? "border-emerald-200 bg-emerald-50/60"
      : tone === "warning"
        ? "border-amber-200 bg-amber-50/60"
        : tone === "danger"
          ? "border-red-200 bg-red-50/60"
          : "border-slate-200 bg-white";

  return (
    <article
      className={`rounded-2xl border p-5 shadow-sm ${toneClass}`}
    >
      <p className="text-xs font-black uppercase tracking-[0.12em] text-slate-400">
        {label}
      </p>
      <p className="mt-3 text-3xl font-black">{value}</p>
    </article>
  );
}

function RuntimeRow({ label, value, wide = false }) {
  return (
    <div
      className={`rounded-xl bg-slate-50 p-4 ${
        wide ? "sm:col-span-2" : ""
      }`}
    >
      <p className="text-xs font-black uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-2 break-all font-semibold text-slate-700">
        {value}
      </p>
    </div>
  );
}
