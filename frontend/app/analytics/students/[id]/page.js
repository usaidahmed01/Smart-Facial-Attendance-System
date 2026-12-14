"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Toast from "../../../components/Toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

const statusMeta = {
  excellent: {
    label: "Excellent",
    className: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  },
  on_track: {
    label: "Eligible for exam",
    className: "bg-sky-100 text-sky-700 ring-sky-200",
  },
  warning: {
    label: "Needs condonation",
    className: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  critical: {
    label: "Detained",
    className: "bg-red-100 text-red-700 ring-red-200",
  },
};

export default function StudentAttendanceAnalyticsPage() {
  const params = useParams();
  const studentId = params.id;

  const [threshold, setThreshold] = useState("75");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const loadStudent = useCallback(async () => {
    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/api/attendance-analytics/students/${studentId}?threshold=${threshold || 75}`,
        { cache: "no-store" },
      );
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.detail || "Student analytics could not be loaded.");
      }

      setData(payload);
    } catch (error) {
      setToast({
        type: "error",
        title: "Student analytics unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [studentId, threshold]);

  useEffect(() => {
    const timer = window.setTimeout(loadStudent, 200);
    return () => window.clearTimeout(timer);
  }, [loadStudent]);

  if (loading && !data) {
    return (
      <main className="min-h-screen p-6">
        <div className="card mx-auto max-w-6xl p-12 text-center text-sm font-semibold text-slate-500">
          Loading student attendance analytics…
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen p-6">
        <Toast toast={toast} onClose={() => setToast(null)} />
        <div className="mx-auto max-w-6xl rounded-[24px] border border-red-200 bg-red-50 p-8">
          <h1 className="text-xl font-bold text-red-800">Student unavailable</h1>
          <Link
            href="/analytics"
            className="mt-5 inline-flex rounded-xl btn-primary px-4 py-2.5 text-sm font-bold text-white"
          >
            Back to Analytics
          </Link>
        </div>
      </main>
    );
  }

  const student = data.student;
  const overall = data.overall;

  return (
    <main className="min-h-screen text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="page-header">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-8">
          <div>
            <p className="eyebrow">
              Student Attendance Intelligence
            </p>
            <h1 className="mt-1 text-2xl font-bold">{student.full_name}</h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/analytics"
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              Back to Analytics
            </Link>
            <Link
              href="/reports"
              className="rounded-xl btn-primary px-4 py-2.5 text-sm font-bold text-white"
            >
              Attendance Reports
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] px-5 py-7 md:px-8">
        <section className="rounded-[28px] hero p-7 text-white md:p-9">
          <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
            <div>
              <p className="text-sm font-semibold text-red-100">
                {student.seat_number}
              </p>
              <h2 className="mt-3 text-3xl font-bold md:text-4xl">
                {student.program_code} · Semester {student.semester_number} ·
                Section {student.section_name}
              </h2>
              <p className="mt-4 text-sm text-slate-200">
                Face status: {student.face_status} · Student status: {student.status}
              </p>
            </div>

            <label className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
              <span className="block eyebrow eyebrow-light">
                Required attendance
              </span>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={threshold}
                  onChange={(event) => setThreshold(event.target.value)}
                  className="w-24 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xl font-bold text-white outline-none"
                />
                <span className="text-xl font-bold">%</span>
              </div>
            </label>
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            label="Attendance"
            value={`${overall.attendance_rate}%`}
            note={`${overall.present_sessions}/${overall.total_sessions} sessions`}
          />
          <MetricCard
            label="Present"
            value={overall.present_sessions}
            note="Closed sessions attended"
          />
          <MetricCard
            label="Absent"
            value={overall.absent_sessions}
            note="Closed sessions missed"
            tone="danger"
          />
          <MetricCard
            label="Shortage"
            value={`${overall.shortage_points}%`}
            note="Percentage points below target"
            tone={overall.shortage_points > 0 ? "danger" : "success"}
          />
          <MetricCard
            label="Recovery"
            value={overall.sessions_needed_to_recover}
            note="Consecutive presents needed"
          />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[0.65fr_1.35fr]">
          <article className="card p-6">
            <p className="eyebrow">
              Current Standing
            </p>
            <h3 className="mt-2 text-xl font-bold">Attendance status</h3>

            <div className="mt-6">
              <StatusBadge status={overall.analytics_status} large />
            </div>

            <div className="mt-6 h-3 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#9B2C31]"
                style={{ width: `${overall.attendance_rate}%` }}
              />
            </div>

            <div className="mt-3 flex justify-between text-xs font-semibold text-slate-500">
              <span>0%</span>
              <span>Required {threshold}%</span>
              <span>100%</span>
            </div>

            {overall.long_absence_alert ? (
              <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800">
                <strong>
                  Absent from every class for{" "}
                  {overall.longest_absence_streak_days} days in a row.
                </strong>{" "}
                Under University of Karachi rules, 15 consecutive days of
                absence without information cancels admission.
                {overall.current_absence_streak_days > 0
                  ? ` The student has been absent since ${overall.current_absence_streak_start}.`
                  : ""}
              </div>
            ) : null}

            {overall.courses_detained > 0 || overall.courses_condonable > 0 ? (
              <p className="mt-4 text-sm font-semibold text-slate-700">
                {overall.courses_detained > 0
                  ? `Detained in ${overall.courses_detained} course(s). `
                  : ""}
                {overall.courses_condonable > 0
                  ? `${overall.courses_condonable} course(s) need the Dean's condonation.`
                  : ""}
              </p>
            ) : null}

            <p className="mt-6 text-sm leading-6 text-slate-500">
              University of Karachi requires {threshold}% in each course. The
              Dean can condone down to 60%; below that the student is detained.
            </p>

            <p className="mt-3 text-sm leading-6 text-slate-500">
              {overall.sessions_needed_to_recover > 0
                ? `The student needs at least ${overall.sessions_needed_to_recover} consecutive future present session(s) to reach the selected requirement, assuming no additional absence.`
                : "The student currently meets the selected attendance requirement."}
            </p>
          </article>

          <article className="card">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="eyebrow">
                Course Breakdown
              </p>
              <h3 className="mt-1 text-xl font-bold">
                Attendance by course and section
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-6 py-4">Course</th>
                    <th className="px-5 py-4">Cohort</th>
                    <th className="px-5 py-4">Present / Total</th>
                    <th className="px-5 py-4">Attendance</th>
                    <th className="px-5 py-4">Recovery</th>
                    <th className="px-5 py-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.course_breakdown.length ? (
                    data.course_breakdown.map((course) => (
                      <tr key={`${course.course_id}-${course.section_name}`}>
                        <td className="px-6 py-4">
                          <p className="font-bold">{course.course_code}</p>
                          <p className="mt-1 max-w-xs text-sm text-slate-500">
                            {course.course_name}
                          </p>
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-600">
                          {course.program_code} · Semester {course.semester_number}
                          <br />
                          Section {course.section_name}
                        </td>
                        <td className="px-5 py-4 text-sm font-semibold">
                          {course.present_sessions}/{course.total_sessions}
                          <p className="mt-1 text-xs font-normal text-slate-400">
                            {course.absent_sessions} absent
                          </p>
                        </td>
                        <td className="px-5 py-4 text-lg font-bold">
                          {course.attendance_rate}%
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-600">
                          {course.sessions_needed_to_recover > 0
                            ? `${course.sessions_needed_to_recover} present`
                            : "Requirement met"}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={course.analytics_status} />
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="px-6 py-12 text-center text-sm text-slate-500">
                        No finalized attendance records are available for this student.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>

        <section className="card mt-6">
          <div className="border-b border-slate-100 px-6 py-5">
            <p className="eyebrow">
              Attendance History
            </p>
            <h3 className="mt-1 text-xl font-bold">Recent closed sessions</h3>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-5 py-4">Course</th>
                  <th className="px-5 py-4">Session</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Method</th>
                  <th className="px-5 py-4">AI Evidence</th>
                  <th className="px-5 py-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent_records.length ? (
                  data.recent_records.map((record) => (
                    <tr key={record.record_id}>
                      <td className="px-6 py-4 text-sm font-semibold text-slate-700">
                        {record.session_date}
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-bold">{record.course_code}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {record.course_name}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {record.session_title}
                        <br />
                        Section {record.section_name}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                            record.status === "present"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {record.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {record.method.replaceAll("_", " ")}
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-500">
                        Similarity:{" "}
                        {record.recognition_similarity == null
                          ? "—"
                          : Number(record.recognition_similarity).toFixed(3)}
                        <br />
                        Liveness:{" "}
                        {record.passive_real_score == null
                          ? "—"
                          : Number(record.passive_real_score).toFixed(3)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link
                          href={`/reports/${record.session_id}`}
                          className="text-xs font-bold text-[#9B2C31]"
                        >
                          Open report →
                        </Link>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7" className="px-6 py-12 text-center text-sm text-slate-500">
                      Attendance history will appear after closed sessions are finalized.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function MetricCard({ label, value, note, tone = "default" }) {
  const className =
    tone === "danger"
      ? "border-red-200 bg-red-50/60"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50/60"
        : "border-slate-200 bg-white";

  return (
    <article className={`rounded-2xl border p-5 shadow-sm ${className}`}>
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-2 text-xs text-slate-400">{note}</p>
    </article>
  );
}

function StatusBadge({ status, large = false }) {
  const meta = statusMeta[status] || statusMeta.warning;

  return (
    <span
      className={`inline-flex rounded-full font-bold uppercase tracking-wide ring-1 ${
        large ? "px-4 py-2 text-sm" : "px-2.5 py-1 text-[10px]"
      } ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
