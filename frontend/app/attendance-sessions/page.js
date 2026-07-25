"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Toast from "@/app/components/Toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

async function readResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.detail || "The request could not be completed.");
  }
  return data;
}

export default function AttendanceSessionsPage() {
  const [programs, setPrograms] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [summary, setSummary] = useState({ active_sessions: 0, today_attendance: 0 });

  const [form, setForm] = useState({
    program_code: "BSCS",
    semester_number: "6",
    section_id: "",
    course_id: "",
    title: "",
    include_additional_students: true,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const loadSessions = useCallback(async () => {
    const [sessionsResponse, summaryResponse] = await Promise.all([
      fetch(`${API_URL}/api/attendance-sessions`, { cache: "no-store" }),
      fetch(`${API_URL}/api/attendance-sessions/summary`, { cache: "no-store" }),
    ]);
    const [sessionsData, summaryData] = await Promise.all([
      readResponse(sessionsResponse),
      readResponse(summaryResponse),
    ]);
    setSessions(sessionsData.items || []);
    setSummary(summaryData);
  }, []);

  const loadSectionsAndCourses = useCallback(async () => {
    if (!form.program_code || !form.semester_number) return;

    const query = new URLSearchParams({
      program_code: form.program_code,
      semester_number: form.semester_number,
    });

    const [sectionsResponse, coursesResponse] = await Promise.all([
      fetch(`${API_URL}/api/sections?${query}`, { cache: "no-store" }),
      fetch(`${API_URL}/api/courses?${query}`, { cache: "no-store" }),
    ]);

    const [sectionData, courseData] = await Promise.all([
      readResponse(sectionsResponse),
      readResponse(coursesResponse),
    ]);

    setSections(sectionData);
    setCourses(courseData);

    setForm((current) => ({
      ...current,
      section_id: sectionData.some((item) => String(item.id) === current.section_id)
        ? current.section_id
        : sectionData[0]
          ? String(sectionData[0].id)
          : "",
      course_id: courseData.some((item) => String(item.id) === current.course_id)
        ? current.course_id
        : courseData[0]
          ? String(courseData[0].id)
          : "",
    }));
  }, [form.program_code, form.semester_number]);

  useEffect(() => {
    async function loadPage() {
      try {
        const [programResponse, semesterResponse] = await Promise.all([
          fetch(`${API_URL}/api/programs`, { cache: "no-store" }),
          fetch(`${API_URL}/api/semesters`, { cache: "no-store" }),
        ]);
        const [programData, semesterData] = await Promise.all([
          readResponse(programResponse),
          readResponse(semesterResponse),
        ]);
        setPrograms(programData);
        setSemesters(semesterData);
        await loadSessions();
      } catch (error) {
        showToast("error", error.message);
      } finally {
        setIsLoading(false);
      }
    }
    loadPage();
  }, [loadSessions, showToast]);

  useEffect(() => {
    loadSectionsAndCourses().catch((error) => showToast("error", error.message));
  }, [loadSectionsAndCourses, showToast]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function createSession(event) {
    event.preventDefault();

    if (!form.section_id || !form.course_id) {
      showToast("warning", "Select a valid section and course first.");
      return;
    }

    try {
      setIsCreating(true);
      const response = await fetch(`${API_URL}/api/attendance-sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section_id: Number(form.section_id),
          course_id: Number(form.course_id),
          title: form.title || null,
          include_additional_students: form.include_additional_students,
        }),
      });
      const data = await readResponse(response);
      showToast("success", data.message);
      setForm((current) => ({ ...current, title: "" }));
      await loadSessions();
    } catch (error) {
      showToast("error", error.message);
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              SmartFace Administration
            </p>
            <h1 className="mt-1 text-xl font-bold">Attendance Sessions</h1>
          </div>
          <Link href="/" className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-semibold text-white">
            Overview
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
            Course-Based Facial Attendance
          </p>
          <h2 className="mt-4 max-w-4xl text-3xl font-bold leading-tight md:text-5xl">
            Start a class session and mark attendance only after identity and liveness verification.
          </h2>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200 md:text-base">
            Regular students must belong to the selected section. Additional or repeat students remain eligible when they are assigned to the selected course.
          </p>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <SummaryCard label="Active Sessions" value={summary.active_sessions} />
          <SummaryCard label="Attendance Marked Today" value={summary.today_attendance} />
          <SummaryCard label="Total Sessions" value={sessions.length} />
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[0.85fr_1.35fr]">
          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">New Session</p>
            <h3 className="mt-2 text-2xl font-bold">Select the class context</h3>

            <form onSubmit={createSession} className="mt-7 space-y-5">
              <Field label="Program">
                <select value={form.program_code} onChange={(event) => updateForm("program_code", event.target.value)} className="input-style">
                  {programs.map((program) => (
                    <option key={program.id} value={program.code}>{program.code} — {program.name}</option>
                  ))}
                </select>
              </Field>

              <Field label="Semester">
                <select value={form.semester_number} onChange={(event) => updateForm("semester_number", event.target.value)} className="input-style">
                  {semesters.map((semester) => (
                    <option key={semester.id} value={semester.number}>{semester.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Section">
                <select value={form.section_id} onChange={(event) => updateForm("section_id", event.target.value)} className="input-style">
                  {sections.length === 0 ? <option value="">No section available</option> : null}
                  {sections.map((section) => (
                    <option key={section.id} value={section.id}>Section {section.name}</option>
                  ))}
                </select>
              </Field>

              <Field label="Course">
                <select value={form.course_id} onChange={(event) => updateForm("course_id", event.target.value)} className="input-style">
                  {courses.length === 0 ? <option value="">No course available</option> : null}
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>{course.code} — {course.name}</option>
                  ))}
                </select>
              </Field>

              <Field label="Session title — optional">
                <input value={form.title} onChange={(event) => updateForm("title", event.target.value)} placeholder="Example: AI Morning Class" className="input-style" />
              </Field>

              <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <input
                  type="checkbox"
                  checked={form.include_additional_students}
                  onChange={(event) => updateForm("include_additional_students", event.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#168aad]"
                />
                <span>
                  <span className="block text-sm font-bold text-slate-800">Include additional/repeat students</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">Students assigned this course as an additional course can attend even if their current section is different.</span>
                </span>
              </label>

              <button
                type="submit"
                disabled={isCreating || !form.section_id || !form.course_id}
                className="h-12 w-full rounded-xl bg-[#173f5f] text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreating ? "Starting Session..." : "Start Attendance Session"}
              </button>
            </form>
          </section>

          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">Session Directory</p>
                <h3 className="mt-2 text-2xl font-bold">Recent attendance sessions</h3>
              </div>
              <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-600">{sessions.length} total</span>
            </div>

            <div className="mt-7 space-y-4">
              {isLoading ? <EmptyState text="Loading attendance sessions..." /> : null}

              {!isLoading && sessions.length === 0 ? (
                <EmptyState text="No attendance session has been created yet." />
              ) : null}

              {sessions.map((session) => (
                <article key={session.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-[#173f5f] px-3 py-1.5 text-xs font-bold text-white">{session.course.code}</span>
                        <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${session.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
                          {session.status}
                        </span>
                      </div>
                      <h4 className="mt-3 text-lg font-bold">{session.title}</h4>
                      <p className="mt-2 text-sm text-slate-500">
                        {session.program.code} · Semester {session.semester.number} · Section {session.section.name}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">{session.session_date} · {session.attendance_count} present</p>
                    </div>

                    <Link href={`/attendance-sessions/${session.id}`} className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#12334d]">
                      {session.status === "active" ? "Open Live Session" : "View Session"}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>

      <style jsx>{`
        :global(.input-style) {
          margin-top: 0.5rem;
          height: 3rem;
          width: 100%;
          border-radius: 0.75rem;
          border: 1px solid #e2e8f0;
          background: white;
          padding: 0 1rem;
          font-size: 0.875rem;
          font-weight: 500;
          outline: none;
          transition: 0.2s ease;
        }
        :global(.input-style:focus) {
          border-color: #168aad;
          box-shadow: 0 0 0 4px rgba(22, 138, 173, 0.12);
        }
      `}</style>
    </main>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function SummaryCard({ label, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-3 text-3xl font-bold text-slate-900">{value}</p>
    </article>
  );
}

function EmptyState({ text }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{text}</div>;
}
