"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import Toast from "../../components/Toast";
import UserMenu from "../../components/UserMenu";
import { useAuth } from "../../components/AuthProvider";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export default function SessionReportPage() {
  const { user, isTeacher, isViewer } = useAuth();
  const params = useParams();
  const sessionId = params.id;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [correctionStatus, setCorrectionStatus] = useState("present");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [toast, setToast] = useState(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/attendance-reports/session/${sessionId}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Report could not be loaded.");
      setData(payload);
    } catch (error) {
      setToast({ type: "error", title: "Report unavailable", message: error.message });
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => { loadReport(); }, [loadReport]);

  const filteredRoster = useMemo(() => {
    if (!data) return [];
    const term = search.trim().toLowerCase();
    return data.roster.filter((item) => {
      const matchesStatus = statusFilter === "all" || item.status === statusFilter;
      const matchesSearch = !term || item.full_name.toLowerCase().includes(term) || item.seat_number.toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [data, search, statusFilter]);

  function openCorrection(student) {
    setSelectedStudent(student);
    setCorrectionStatus(student.status === "present" ? "absent" : "present");
    setReason("");
  }

  async function saveCorrection(event) {
    event.preventDefault();
    if (!selectedStudent) return;
    setSaving(true);
    try {
      const response = await fetch(`${API_URL}/api/attendance-reports/session/${sessionId}/students/${selectedStudent.student_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: correctionStatus, reason }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Correction could not be saved.");
      setSelectedStudent(null);
      setToast({ type: "success", title: "Attendance updated", message: payload.message });
      await loadReport();
    } catch (error) {
      setToast({ type: "error", title: "Correction failed", message: error.message });
    } finally {
      setSaving(false);
    }
  }

  async function finalizeAbsentees() {
    setFinalizing(true);
    try {
      const response = await fetch(`${API_URL}/api/attendance-reports/session/${sessionId}/finalize-absentees`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Absentees could not be finalized.");
      setToast({ type: "success", title: "Absentees finalized", message: payload.message });
      await loadReport();
    } catch (error) {
      setToast({ type: "error", title: "Finalization failed", message: error.message });
    } finally {
      setFinalizing(false);
    }
  }

  if (loading && !data) {
    return <main className="min-h-screen bg-[#f4f7fb] px-5 py-20 text-center text-sm text-slate-500">Loading session report...</main>;
  }

  if (!data) {
    return <main className="min-h-screen bg-[#f4f7fb] px-5 py-20 text-center"><p className="text-xl font-bold">Report not available</p><Link href="/reports" className="mt-5 inline-flex rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white">Back to reports</Link></main>;
  }

  const { session, summary } = data;

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Attendance Report</p>
            <h1 className="mt-1 text-2xl font-bold">{session.course.code} · {session.section.name}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/reports" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">All reports</Link>
            <a href={`${API_URL}/api/attendance-reports/session/${sessionId}/export.csv`} className="rounded-xl bg-[#168aad] px-4 py-2.5 text-sm font-bold text-white">Export CSV</a>
            <UserMenu compact />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] p-5 md:p-8">
        {isViewer ? (
          <section className="mb-5 rounded-2xl border border-cyan-200 bg-cyan-50 px-5 py-4">
            <p className="font-black text-[#176b87]">Viewer read-only report</p>
            <p className="mt-1 text-sm text-cyan-900">
              You can inspect and export this report. Finalizing absentees and correcting attendance require a Teacher account.
            </p>
          </section>
        ) : null}

        <section className="rounded-[30px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-9">
          <div className="flex flex-wrap items-end justify-between gap-7">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold ring-1 ring-white/20">{session.course.code}</span>
                <span className={`rounded-full px-3 py-1.5 text-xs font-black uppercase ${session.status === "closed" ? "bg-slate-100/15 text-slate-100" : "bg-emerald-300/20 text-emerald-100"}`}>{session.status}</span>
              </div>
              <h2 className="mt-4 text-3xl font-bold md:text-4xl">{session.course.name}</h2>
              <p className="mt-3 text-sm text-slate-200">{session.program.code} · Semester {session.semester.number} · Section {session.section.name} · {formatDate(session.session_date)}</p>
            </div>
            <div className="min-w-44 rounded-2xl bg-white/10 p-5 text-center ring-1 ring-white/15">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-300">Attendance Rate</p>
              <p className="mt-2 text-4xl font-black">{summary.attendance_rate}%</p>
            </div>
          </div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard label="Roster" value={summary.total_students} />
          <SummaryCard label="Present" value={summary.present_students} accent="emerald" />
          <SummaryCard label="Absent" value={summary.absent_students} accent="red" />
          <SummaryCard label="Pending" value={summary.pending_students} accent="amber" />
          <SummaryCard label="Manual Changes" value={summary.manual_corrections} accent="cyan" />
        </section>

        {summary.unfinalized_absentees > 0 ? (
          <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <div>
              <p className="font-bold text-amber-950">Older closed session detected</p>
              <p className="mt-1 text-sm text-amber-800">{summary.unfinalized_absentees} calculated absentee records are not stored yet.</p>
            </div>
            {isTeacher ? (
              <button type="button" onClick={finalizeAbsentees} disabled={finalizing} className="rounded-xl bg-amber-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{finalizing ? "Finalizing..." : "Finalize Absentees"}</button>
            ) : (
              <span className="rounded-xl bg-white px-4 py-2.5 text-xs font-black text-amber-800 ring-1 ring-amber-200">Teacher action required</span>
            )}
          </section>
        ) : null}

        {session.status === "active" ? (
          <section className="mt-6 rounded-2xl border border-cyan-200 bg-cyan-50 p-5 text-sm text-cyan-900">The session is still active. Students without a verified record appear as <strong>Pending</strong>. Close the session to automatically finalize them as absent.</section>
        ) : null}

        <section className="mt-7 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 px-5 py-5 md:px-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Student Roster</p>
              <h3 className="mt-1 text-xl font-bold">{filteredRoster.length} students shown</h3>
            </div>
            <div className="flex flex-wrap gap-3">
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or seat number" className="min-w-64 rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#168aad]" />
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-[#168aad]">
                <option value="all">All statuses</option>
                <option value="present">Present</option>
                <option value="absent">Absent</option>
                <option value="pending">Pending</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse">
              <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400"><th className="px-5 py-4">Student</th><th className="px-5 py-4">Academic placement</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Method</th><th className="px-5 py-4">Time</th><th className="px-5 py-4">AI evidence</th><th className="px-5 py-4 text-right">Action</th></tr></thead>
              <tbody>
                {filteredRoster.map((student) => (
                  <tr key={student.student_id} className="border-b border-slate-100 hover:bg-slate-50/70">
                    <td className="px-5 py-4"><p className="font-bold">{student.full_name}</p><p className="mt-1 text-sm text-slate-500">{student.seat_number}</p></td>
                    <td className="px-5 py-4"><p className="text-sm font-semibold">{student.program_code} · Semester {student.semester_number}</p><p className="mt-1 text-xs text-slate-500">Section {student.section_name} · {student.enrollment_type}</p></td>
                    <td className="px-5 py-4"><AttendanceBadge status={student.status} /></td>
                    <td className="px-5 py-4"><p className="text-sm font-semibold text-slate-700">{methodLabel(student.method)}</p>{student.is_manual ? <p className="mt-1 text-xs font-bold text-amber-600">Audited correction</p> : null}</td>
                    <td className="px-5 py-4 text-sm text-slate-600">{formatDateTime(student.marked_at)}</td>
                    <td className="px-5 py-4"><p className="text-xs text-slate-500">Similarity: {formatScore(student.recognition_similarity)}</p><p className="mt-1 text-xs text-slate-500">Liveness: {formatScore(student.passive_real_score)}</p></td>
                    <td className="px-5 py-4 text-right">
                      {isTeacher ? (
                        <button type="button" disabled={session.status !== "closed"} onClick={() => openCorrection(student)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Correct status</button>
                      ) : (
                        <span className="text-xs font-bold text-slate-400">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredRoster.length === 0 ? <tr><td colSpan="7" className="px-5 py-14 text-center text-sm text-slate-500">No students match this view.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Audit Trail</p>
            <h3 className="mt-2 text-2xl font-bold">Manual correction history</h3>
            <p className="mt-2 text-sm text-slate-500">Every change preserves the old status, operator name, reason and timestamp.</p>
          </div>
          <div className="mt-6 space-y-3">
            {data.correction_logs.map((log) => (
              <article key={log.id} className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 p-4">
                <div><p className="font-bold">{log.full_name} <span className="font-medium text-slate-400">· {log.seat_number}</span></p><p className="mt-2 text-sm text-slate-600">{log.previous_status} → <strong>{log.new_status}</strong> · {log.reason}</p></div>
                <div className="text-right text-xs text-slate-500"><p className="font-bold text-slate-700">{log.changed_by}</p><p className="mt-1">{formatDateTime(log.corrected_at)}</p></div>
              </article>
            ))}
            {data.correction_logs.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-200 px-5 py-10 text-center text-sm text-slate-500">No manual corrections have been made.</div> : null}
          </div>
        </section>
      </div>

      {selectedStudent && isTeacher ? (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
          <form onSubmit={saveCorrection} className="w-full max-w-lg rounded-[26px] bg-white p-6 shadow-2xl md:p-8">
            <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#168aad]">Manual Correction</p><h3 className="mt-2 text-2xl font-bold">{selectedStudent.full_name}</h3><p className="mt-1 text-sm text-slate-500">Current status: {selectedStudent.status}</p></div><button type="button" onClick={() => setSelectedStudent(null)} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-bold">×</button></div>
            <div className="mt-6 space-y-4">
              <label className="block"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">New status</span><select value={correctionStatus} onChange={(event) => setCorrectionStatus(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 outline-none focus:border-[#168aad]"><option value="present">Present</option><option value="absent">Absent</option></select></label>
              <div className="rounded-xl border border-cyan-100 bg-cyan-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#168aad]">Correction by</p>
                <p className="mt-1 text-sm font-black text-slate-900">{user?.full_name}</p>
                <p className="mt-1 text-xs text-slate-500">The authenticated Teacher account is recorded automatically.</p>
              </div>
              <label className="block"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Reason</span><textarea required minLength={5} maxLength={300} rows={4} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain why this correction is required..." className="mt-2 w-full resize-none rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-[#168aad]" /></label>
            </div>
            <div className="mt-7 flex justify-end gap-3"><button type="button" onClick={() => setSelectedStudent(null)} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold">Cancel</button><button type="submit" disabled={saving} className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{saving ? "Saving..." : "Save correction"}</button></div>
          </form>
        </div>
      ) : null}
    </main>
  );
}

function SummaryCard({ label, value, accent = "slate" }) {
  const styles = { slate: "text-slate-900", emerald: "text-emerald-700", red: "text-red-700", amber: "text-amber-700", cyan: "text-[#168aad]" };
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-medium text-slate-500">{label}</p><p className={`mt-3 text-3xl font-black ${styles[accent]}`}>{value}</p></article>;
}

function AttendanceBadge({ status }) {
  const styles = { present: "bg-emerald-50 text-emerald-700", absent: "bg-red-50 text-red-700", pending: "bg-amber-50 text-amber-700" };
  return <span className={`rounded-full px-3 py-1.5 text-xs font-black uppercase tracking-wide ${styles[status] || "bg-slate-100 text-slate-600"}`}>{status}</span>;
}

function methodLabel(method) {
  return { face_liveness: "Face + Liveness", automatic_absent: "Automatic", manual_correction: "Manual correction" }[method] || "Not marked";
}

function formatScore(value) {
  return typeof value === "number" ? value.toFixed(4) : "—";
}

function formatDate(value) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString() : "—";
}
