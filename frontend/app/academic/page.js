"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Toast from "../components/Toast";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

async function readResponse(response) {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.detail || "The server could not complete this request.",
    );
  }

  return data;
}

function defaultTermNumber() {
  const month = new Date().getMonth() + 1;
  return month <= 6 ? "1" : "2";
}

export default function AcademicSetupPage() {
  const [programs, setPrograms] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sections, setSections] = useState([]);
  const [activeTerm, setActiveTerm] = useState(null);

  const [summary, setSummary] = useState({
    programs: 0,
    semesters: 0,
    courses: 0,
    curriculum_entries: 0,
    sections: 0,
    active_term: null,
  });

  const [selectedProgram, setSelectedProgram] = useState("BSCS");
  const [selectedSemester, setSelectedSemester] = useState("6");
  const [sectionName, setSectionName] = useState("");
  const [termYear, setTermYear] = useState(
    String(new Date().getFullYear()),
  );
  const [termNumber, setTermNumber] = useState(defaultTermNumber());

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [isCreatingSection, setIsCreatingSection] = useState(false);
  const [isSavingTerm, setIsSavingTerm] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => {
    setToast(null);
  }, []);

  const loadSummary = useCallback(async () => {
    const response = await fetch(`${API_URL}/api/academic/summary`, {
      cache: "no-store",
    });

    const data = await readResponse(response);
    setSummary(data);
  }, []);

  const loadActiveTerm = useCallback(async () => {
    const response = await fetch(
      `${API_URL}/api/academic-terms/active`,
      { cache: "no-store" },
    );

    const data = await readResponse(response);
    setActiveTerm(data.active_term);

    if (data.active_term) {
      setTermYear(String(data.active_term.year));
      setTermNumber(String(data.active_term.term_number));
    }
  }, []);

  const loadAcademicOptions = useCallback(async () => {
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

      await Promise.all([loadSummary(), loadActiveTerm()]);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsInitialLoading(false);
    }
  }, [loadActiveTerm, loadSummary, showToast]);

  const loadSelectedAcademicData = useCallback(async () => {
    if (!selectedProgram || !selectedSemester) {
      return;
    }

    try {
      setIsDataLoading(true);

      const query = new URLSearchParams({
        program_code: selectedProgram,
        semester_number: selectedSemester,
      });

      const [courseResponse, sectionResponse] = await Promise.all([
        fetch(`${API_URL}/api/courses?${query.toString()}`, {
          cache: "no-store",
        }),
        fetch(`${API_URL}/api/sections?${query.toString()}`, {
          cache: "no-store",
        }),
      ]);

      const [courseData, sectionData] = await Promise.all([
        readResponse(courseResponse),
        readResponse(sectionResponse),
      ]);

      setCourses(courseData);
      setSections(sectionData);
    } catch (requestError) {
      setCourses([]);
      setSections([]);
      showToast("error", requestError.message);
    } finally {
      setIsDataLoading(false);
    }
  }, [selectedProgram, selectedSemester, showToast]);

  useEffect(() => {
    loadAcademicOptions();
  }, [loadAcademicOptions]);

  useEffect(() => {
    loadSelectedAcademicData();
  }, [loadSelectedAcademicData]);

  async function handleActivateTerm(event) {
    event.preventDefault();

    try {
      setIsSavingTerm(true);

      const response = await fetch(
        `${API_URL}/api/academic-terms/active`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            year: Number(termYear),
            term_number: Number(termNumber),
          }),
        },
      );

      const data = await readResponse(response);
      setActiveTerm(data.active_term);
      await loadSummary();
      showToast("success", data.message);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsSavingTerm(false);
    }
  }

  async function handleCreateSection(event) {
    event.preventDefault();

    const normalizedSectionName = sectionName.trim().toUpperCase();

    if (!normalizedSectionName) {
      showToast("warning", "Enter a section name before continuing.");
      return;
    }

    try {
      setIsCreatingSection(true);

      const response = await fetch(`${API_URL}/api/sections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          program_code: selectedProgram,
          semester_number: Number(selectedSemester),
          name: normalizedSectionName,
        }),
      });

      const createdSection = await readResponse(response);
      setSectionName("");

      await Promise.all([loadSelectedAcademicData(), loadSummary()]);

      showToast(
        "success",
        `Section ${createdSection.name} created for ${createdSection.program_code} Semester ${createdSection.semester_number}.`,
      );
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsCreatingSection(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={closeToast} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              SmartFace Administration
            </p>
            <h1 className="mt-1 text-xl font-bold">Academic Setup</h1>
          </div>

          <Link
            href="/"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
          >
            Back to Overview
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
              University Academic Structure
            </p>
            <h2 className="mt-4 text-3xl font-bold leading-tight md:text-5xl">
              Manage programs, terms, courses and sections.
            </h2>
            <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-200 md:text-base">
              Course names and codes come from the stored university catalog,
              while the active academic term is configured once from this page.
            </p>
          </div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard label="Programs" value={summary.programs} />
          <SummaryCard label="Semesters" value={summary.semesters} />
          <SummaryCard label="Courses" value={summary.courses} />
          <SummaryCard
            label="Curriculum Entries"
            value={summary.curriculum_entries}
          />
          <SummaryCard label="Sections" value={summary.sections} />
        </section>

        <section className="mt-7 grid gap-7 xl:grid-cols-[1.15fr_0.85fr]">
          <article className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              Academic Calendar
            </p>
            <h3 className="mt-2 text-2xl font-bold">Active academic term</h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              This setting guides expected-semester calculations during student
              registration. It does not permanently block students.
            </p>

            <form
              onSubmit={handleActivateTerm}
              className="mt-6 grid gap-4 md:grid-cols-[1fr_1.4fr_auto]"
            >
              <Field label="Academic year">
                <input
                  type="number"
                  min="2020"
                  max="2100"
                  value={termYear}
                  onChange={(event) => setTermYear(event.target.value)}
                  className="input-control"
                />
              </Field>

              <Field label="Academic term">
                <select
                  value={termNumber}
                  onChange={(event) => setTermNumber(event.target.value)}
                  className="input-control"
                >
                  <option value="1">First Term — January to June</option>
                  <option value="2">Second Term — July to November</option>
                </select>
              </Field>

              <button
                type="submit"
                disabled={isSavingTerm}
                className="mt-auto h-12 rounded-xl bg-[#173f5f] px-5 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSavingTerm ? "Saving..." : "Activate Term"}
              </button>
            </form>
          </article>

          <article className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              Current Setting
            </p>
            {activeTerm ? (
              <>
                <h3 className="mt-2 text-2xl font-bold">{activeTerm.name}</h3>
                <p className="mt-3 text-sm text-slate-500">
                  {activeTerm.start_date} to {activeTerm.end_date}
                </p>
                <span className="mt-5 inline-flex rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-700">
                  Active
                </span>
              </>
            ) : (
              <EmptyState
                message="No academic term is active yet."
                compact
              />
            )}
          </article>
        </section>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
            Academic Filter
          </p>
          <h3 className="mt-2 text-2xl font-bold">
            Select a program and semester
          </h3>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Courses and sections update automatically.
          </p>

          <div className="mt-7 grid gap-5 md:grid-cols-2">
            <Field label="Program">
              <select
                value={selectedProgram}
                onChange={(event) => setSelectedProgram(event.target.value)}
                disabled={isInitialLoading}
                className="input-control"
              >
                {programs.map((program) => (
                  <option key={program.id} value={program.code}>
                    {program.code} — {program.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Semester">
              <select
                value={selectedSemester}
                onChange={(event) => setSelectedSemester(event.target.value)}
                disabled={isInitialLoading}
                className="input-control"
              >
                {semesters.map((semester) => (
                  <option key={semester.id} value={semester.number}>
                    {semester.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[1.5fr_1fr]">
          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Official Course Catalog
                </p>
                <h3 className="mt-2 text-2xl font-bold">
                  {selectedProgram} — Semester {selectedSemester}
                </h3>
              </div>
              <span className="rounded-full bg-cyan-50 px-4 py-2 text-xs font-semibold text-[#168aad]">
                {courses.length} courses
              </span>
            </div>

            <div className="mt-7">
              {isDataLoading ? (
                <EmptyState message="Loading academic records..." />
              ) : courses.length === 0 ? (
                <EmptyState message="No courses are currently available for this program and semester." />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {courses.map((course) => (
                    <article
                      key={course.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-5 transition hover:border-cyan-200 hover:bg-cyan-50/40"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="rounded-lg bg-[#173f5f] px-3 py-1.5 text-xs font-bold text-white">
                          {course.code}
                        </span>
                        {course.is_provisional ? (
                          <span className="text-xs font-semibold text-amber-600">
                            Provisional
                          </span>
                        ) : null}
                      </div>
                      <h4 className="mt-4 font-bold leading-6 text-slate-900">
                        {course.name}
                      </h4>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              Section Management
            </p>
            <h3 className="mt-2 text-2xl font-bold">Create a section</h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              The new section will belong to {selectedProgram} Semester{" "}
              {selectedSemester}.
            </p>

            <form onSubmit={handleCreateSection} className="mt-6">
              <Field label="Section name">
                <input
                  value={sectionName}
                  onChange={(event) =>
                    setSectionName(event.target.value.toUpperCase())
                  }
                  placeholder="Example: A"
                  maxLength={20}
                  className="input-control uppercase placeholder:normal-case"
                />
              </Field>

              <button
                type="submit"
                disabled={isCreatingSection}
                className="mt-4 h-12 w-full rounded-xl bg-[#173f5f] px-5 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreatingSection ? "Creating Section..." : "Create Section"}
              </button>
            </form>

            <div className="mt-8 border-t border-slate-200 pt-6">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900">Existing sections</h4>
                <span className="text-xs font-semibold text-slate-400">
                  {sections.length} total
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {isDataLoading ? (
                  <EmptyState message="Loading sections..." compact />
                ) : sections.length === 0 ? (
                  <EmptyState
                    message="No section has been created yet."
                    compact
                  />
                ) : (
                  sections.map((section) => (
                    <div
                      key={section.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          Section {section.name}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {section.program_code} · Semester{" "}
                          {section.semester_number}
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        Active
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      <style jsx>{`
        :global(.input-control) {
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

        :global(.input-control:focus) {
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

function EmptyState({ message, compact = false }) {
  return (
    <div
      className={`rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center text-sm text-slate-500 ${
        compact ? "mt-4 px-4 py-6" : "px-5 py-12"
      }`}
    >
      {message}
    </div>
  );
}
