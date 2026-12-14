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
            "System health could not be checked.",
        );
      }

      setData(payload);
    } catch (error) {
      setToast({
        type: "error",
        title: "System health unavailable",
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
    <main className="min-h-screen text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="page-header relative z-20">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="eyebrow">
              Before class
            </p>
            <h1 className="mt-1 text-xl font-black">
              System Health
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/system"
              className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 sm:inline-flex"
            >
              Settings & Backups
            </Link>
            <Link
              href="/"
              className="hidden rounded-xl btn-primary px-4 py-2.5 text-sm font-bold text-white sm:inline-flex"
            >
              Dashboard
            </Link>
            <UserMenu compact />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[30px] hero p-7 text-white shadow-red-950/15 md:p-9">
          <div className="grid gap-7 lg:grid-cols-[1.25fr_0.75fr] lg:items-end">
            <div>
              <p className="eyebrow eyebrow-light">
                Is everything ready?
              </p>
              <h2 className="mt-4 max-w-4xl text-3xl font-black leading-tight md:text-5xl">
                Check that SmartFace is ready to take attendance.
              </h2>
              <p className="mt-5 max-w-3xl text-sm leading-7 text-red-50/90">
                This page checks the database connection, data-integrity
                protections, face recognition and liveness engines, photo and
                backup storage, and sign-in security.
              </p>
            </div>

            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
              <p className="eyebrow eyebrow-light">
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
                      : "Checking..."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {loading ? (
          <section className="card mt-6 p-14 text-center text-sm font-bold text-slate-500">
            Checking SmartFace…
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

            {data.acid && data.acid.atomicity ? (
              <AcidPanel acid={data.acid} />
            ) : null}

            <section className="card mt-6 flex flex-wrap items-center justify-between gap-4 p-6 md:p-8">
              <p className="text-sm text-slate-500">
                Fixed something? Run the checks again to confirm.
              </p>
              <button
                type="button"
                onClick={loadDiagnostics}
                className="rounded-xl btn-primary px-5 py-3 text-sm font-black text-white"
              >
                Check Again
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
            More details
          </summary>
          <ul className="mt-3 space-y-1 text-xs leading-5 text-slate-600">
            {Object.entries(check.details).map(([key, value]) => (
              <li key={key}>
                <span className="font-bold capitalize">{key.replaceAll("_", " ")}:</span>{" "}
                {Array.isArray(value) ? value.join(", ") || "none" : String(value)}
              </li>
            ))}
          </ul>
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

const ACID_PROPERTIES = [
  {
    key: "atomicity",
    letter: "A",
    title: "Atomicity",
    plain: "All or nothing",
    example:
      "Closing a session and marking every missing student absent is saved as one unit. If anything fails, nothing is saved.",
  },
  {
    key: "consistency",
    letter: "C",
    title: "Consistency",
    plain: "Only valid data",
    example:
      "The database itself rejects impossible records, such as an unknown attendance status or a second active session for the same class.",
  },
  {
    key: "isolation",
    letter: "I",
    title: "Isolation",
    plain: "No interference",
    example:
      "If two camera frames mark the same student at once, exactly one record is created, and a session cannot close in the middle of a check-in.",
  },
  {
    key: "durability",
    letter: "D",
    title: "Durability",
    plain: "Saved means saved",
    example:
      "A change is confirmed only after it is written to disk, so a power cut right after saving cannot lose it.",
  },
];

function AcidPanel({ acid }) {
  const inventory = acid.consistency?.inventory || {};
  const durability = acid.durability?.settings || {};

  return (
    <section className="card mt-6 p-6 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">
            Data integrity
          </p>
          <h3 className="mt-2 text-2xl font-black">ACID protection</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
            SmartFace stores attendance in a transactional database that
            guarantees the four ACID properties. These values are read live
            from the database server.
          </p>
        </div>
        {acid.server_version ? (
          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">
            Database server {acid.server_version}
          </span>
        ) : null}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {ACID_PROPERTIES.map((property) => {
          const state = acid[property.key] || {};
          const ready = state.status === "ready";
          return (
            <article
              key={property.key}
              className={`rounded-2xl border p-5 ${
                ready ? "border-emerald-200 bg-emerald-50/40" : "border-amber-200 bg-amber-50/50"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#80161B] text-lg font-black text-white">
                  {property.letter}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                    ready ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {ready ? "Active" : "Check"}
                </span>
              </div>
              <h4 className="mt-4 text-lg font-black">{property.title}</h4>
              <p className="text-xs font-bold uppercase tracking-wide text-[#9B2C31]">
                {property.plain}
              </p>
              <p className="mt-3 text-sm leading-6 text-slate-600">{state.summary}</p>
              <p className="mt-3 text-xs leading-5 text-slate-500">{property.example}</p>
            </article>
          );
        })}
      </div>

      <div className="mt-6 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <FactRow label="Validation rules (CHECK)" value={inventory.check_constraints} />
        <FactRow label="Relationships (FOREIGN KEY)" value={inventory.foreign_keys} />
        <FactRow
          label="Uniqueness rules"
          value={(inventory.unique_constraints || 0) + (inventory.partial_unique_indexes || 0)}
        />
        <FactRow label="Default isolation level" value={acid.isolation?.default_level || "-"} />
        <FactRow label="Commit flushed to disk" value={durability.synchronous_commit} />
        <FactRow label="Disk sync (fsync)" value={durability.fsync} />
        <FactRow label="Crash-safe page writes" value={durability.full_page_writes} />
        <FactRow label="Write-ahead log level" value={durability.wal_level} />
      </div>
    </section>
  );
}

function FactRow({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
      <span className="text-slate-500">{label}</span>
      <span className="font-black text-slate-900">{value ?? "-"}</span>
    </div>
  );
}
