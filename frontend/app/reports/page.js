"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Toast from "../components/Toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const initialFilters = {
  search: "",
  status: "",
  programCode: "",
  semesterNumber: "",
  dateFrom: "",
  dateTo: "",
  pageSize: "10",
};

export default function AttendanceReportsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({
    items: [],
    total: 0,
    page: 1,
    total_pages: 1,
    summary: {},
  });
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.search.trim()) params.set("search", filters.search.trim());
    if (filters.status) params.set("status", filters.status);
    if (filters.programCode.trim()) params.set("program_code", filters.programCode.trim());
    if (filters.semesterNumber) params.set("semester_number", filters.semesterNumber);
    if (filters.dateFrom) params.set("date_from", filters.dateFrom);
    if (filters.dateTo) params.set("date_to", filters.dateTo);
    params.set("page", String(page));
    params.set("page_size", filters.pageSize);
    return params.toString();
  }, [filters, page]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/attendance-reports?${queryString}`, {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Reports could not be loaded.");
      setData(payload);
    } catch (error) {
      setToast({ type: "error", title: "Reports unavailable", message: error.message });
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const timer = window.setTimeout(loadReports, 250);
    return () => window.clearTimeout(timer);
  }, [loadReports]);

  function updateFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }

  function resetFilters() {
    setFilters(initialFilters);
    setPage(1);
  }

  const summary = data.summary || {};

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Attendance Intelligence</p>
            <h1 className="mt-1 text-2xl font-bold">Reports & Corrections</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Overview</Link>
            <Link href="/attendance-sessions" className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-bold text-white">Attendance Sessions</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[30px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <div className="grid gap-8 xl:grid-cols-[1fr_0.65fr] xl:items-end">
            <div>
              <span className="rounded-full bg-cyan-300/15 px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] text-cyan-100 ring-1 ring-cyan-200/20">Step 10</span>
              <h2 className="mt-5 max-w-3xl text-3xl font-bold leading-tight md:text-5xl">Turn every verified session into an auditable attendance report.</h2>
              <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-200 md:text-base">Review present and absent students, export CSV files, and record every manual correction with an operator and reason.</p>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-3xl bg-white/10 p-4 ring-1 ring-white/15">
              <HeroMetric label="Closed" value={summary.closed_sessions || 0} />
              <HeroMetric label="Active" value={summary.active_sessions || 0} />
              <HeroMetric label="Present" value={summary.present_records || 0} />
              <HeroMetric label="Absent" value={summary.absent_records || 0} />
            </div>
          </div>
        </section>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm md:p-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Report Filters</p>
              <h3 className="mt-2 text-xl font-bold">Find a course session</h3>
            </div>
            <button type="button" onClick={resetFilters} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Reset filters</button>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-7">
            <label className="xl:col-span-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Search</span>
              <input value={filters.search} onChange={(event) => updateFilter("search", event.target.value)} placeholder="Course, code, section..." className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#168aad]" />
            </label>
            <FilterSelect label="Status" value={filters.status} onChange={(value) => updateFilter("status", value)} options={[{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "closed", label: "Closed" }]} />
            <label>
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Program</span>
              <input value={filters.programCode} onChange={(event) => updateFilter("programCode", event.target.value.toUpperCase())} placeholder="BSCS" className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#168aad]" />
            </label>
            <FilterSelect label="Semester" value={filters.semesterNumber} onChange={(value) => updateFilter("semesterNumber", value)} options={[{ value: "", label: "All" }, ...Array.from({ length: 8 }, (_, index) => ({ value: String(index + 1), label: `Semester ${index + 1}` }))]} />
            <label>
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">From</span>
              <input type="date" value={filters.dateFrom} onChange={(event) => updateFilter("dateFrom", event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-[#168aad]" />
            </label>
            <label>
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">To</span>
              <input type="date" value={filters.dateTo} onChange={(event) => updateFilter("dateTo", event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-[#168aad]" />
            </label>
          </div>
        </section>

        <section className="mt-7 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-5 md:px-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Session Reports</p>
              <h3 className="mt-1 text-xl font-bold">{data.total || 0} matching sessions</h3>
            </div>
            <FilterSelect compact label="Rows" value={filters.pageSize} onChange={(value) => updateFilter("pageSize", value)} options={[{ value: "10", label: "10" }, { value: "20", label: "20" }, { value: "50", label: "50" }]} />
          </div>

          {loading ? (
            <div className="px-6 py-16 text-center text-sm text-slate-500">Loading attendance reports...</div>
          ) : data.items.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-lg font-bold">No matching sessions</p>
              <p className="mt-2 text-sm text-slate-500">Change the filters or create an attendance session first.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.items.map((item) => (
                <ReportRow key={item.id} item={item} />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 px-5 py-5 md:px-7">
            <p className="text-sm text-slate-500">Page {data.page || 1} of {data.total_pages || 1}</p>
            <div className="flex gap-2">
              <button type="button" disabled={(data.page || 1) <= 1} onClick={() => setPage((value) => Math.max(value - 1, 1))} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
              <button type="button" disabled={(data.page || 1) >= (data.total_pages || 1)} onClick={() => setPage((value) => value + 1)} className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Next</button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function ReportRow({ item }) {
  const summary = item.summary || {};
  return (
    <article className="grid gap-5 px-5 py-6 transition hover:bg-slate-50/70 md:px-7 xl:grid-cols-[1fr_auto] xl:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-cyan-50 px-2.5 py-1 text-xs font-bold text-[#168aad]">{item.course.code}</span>
          <StatusBadge status={item.status} />
          <span className="text-xs font-semibold text-slate-400">{formatDate(item.session_date)}</span>
        </div>
        <h4 className="mt-3 truncate text-lg font-bold">{item.course.name}</h4>
        <p className="mt-1 text-sm text-slate-500">{item.program.code} · Semester {item.semester.number} · Section {item.section.name}</p>
        <div className="mt-4 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniMetric label="Present" value={summary.present_students || 0} />
          <MiniMetric label="Absent" value={summary.absent_students || 0} />
          <MiniMetric label="Pending" value={summary.pending_students || 0} />
          <MiniMetric label="Rate" value={`${summary.attendance_rate || 0}%`} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2 xl:justify-end">
        {summary.manual_corrections > 0 ? <span className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700">{summary.manual_corrections} manual</span> : null}
        <Link href={`/reports/${item.id}`} className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white">Open report</Link>
      </div>
    </article>
  );
}

function FilterSelect({ label, value, onChange, options, compact = false }) {
  return (
    <label>
      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={`mt-2 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-[#168aad] ${compact ? "px-3 py-2.5" : "w-full px-4 py-3"}`}>
        {options.map((option) => <option key={option.value || "all"} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function HeroMetric({ label, value }) {
  return <div className="rounded-2xl bg-white/10 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-300">{label}</p><p className="mt-2 text-2xl font-black">{value}</p></div>;
}

function MiniMetric({ label, value }) {
  return <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 font-bold">{value}</p></div>;
}

function StatusBadge({ status }) {
  const active = status === "active";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{status}</span>;
}

function formatDate(value) {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
