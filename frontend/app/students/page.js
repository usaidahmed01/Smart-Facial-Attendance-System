"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { useAuth } from "../components/AuthProvider";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const initialForm = {
  full_name: "",
  seat_number: "",
  email: "",
  program_code: "BSCS",
  semester_number: "6",
  section_id: "",
};

const initialDirectory = {
  program_code: "BSCS",
  semester_number: "6",
  section_id: "",
  search: "",
  face_status: "all",
  page: 1,
  page_size: 10,
};

const emptyStudentResponse = {
  total: 0,
  pending_faces: 0,
  registered_faces: 0,
  active_students: 0,
  page: 1,
  page_size: 10,
  total_pages: 1,
  items: [],
  summary: {
    total_students: 0,
    pending_faces: 0,
    registered_faces: 0,
    active_students: 0,
  },
};

async function readResponse(response) {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.detail || "The request could not be completed.",
    );
  }

  return data;
}

export default function StudentsPage() {
  const { user, isTeacher, isViewer } = useAuth();
  const [programs, setPrograms] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [registrationSections, setRegistrationSections] = useState([]);
  const [directorySections, setDirectorySections] = useState([]);
  const [students, setStudents] = useState(emptyStudentResponse);

  const [form, setForm] = useState(initialForm);
  const [seatPreview, setSeatPreview] = useState(null);
  const [directory, setDirectory] = useState(initialDirectory);
  const [searchInput, setSearchInput] = useState("");

  const [isPageLoading, setIsPageLoading] = useState(true);
  const [isDirectoryLoading, setIsDirectoryLoading] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => {
    setToast(null);
  }, []);

  const loadRegistrationSections = useCallback(async () => {
    if (!isTeacher) {
      setRegistrationSections([]);
      return;
    }

    if (!form.program_code || !form.semester_number) {
      return;
    }

    try {
      const query = new URLSearchParams({
        program_code: form.program_code,
        semester_number: form.semester_number,
      });

      const response = await fetch(
        `${API_URL}/api/sections?${query.toString()}`,
        { cache: "no-store" },
      );

      const data = await readResponse(response);
      setRegistrationSections(data);

      setForm((currentForm) => {
        const currentSectionExists = data.some(
          (section) => String(section.id) === currentForm.section_id,
        );

        return {
          ...currentForm,
          section_id: currentSectionExists
            ? currentForm.section_id
            : data.length > 0
              ? String(data[0].id)
              : "",
        };
      });
    } catch (requestError) {
      setRegistrationSections([]);
      showToast("error", requestError.message);
    }
  }, [form.program_code, form.semester_number, isTeacher, showToast]);

  const loadDirectorySections = useCallback(async () => {
    if (!directory.program_code || !directory.semester_number) {
      return;
    }

    try {
      const query = new URLSearchParams({
        program_code: directory.program_code,
        semester_number: directory.semester_number,
      });

      const response = await fetch(
        `${API_URL}/api/sections?${query.toString()}`,
        { cache: "no-store" },
      );

      const data = await readResponse(response);
      setDirectorySections(data);

      setDirectory((currentDirectory) => {
        const currentSectionExists = data.some(
          (section) =>
            String(section.id) === currentDirectory.section_id,
        );

        return {
          ...currentDirectory,
          section_id: currentSectionExists
            ? currentDirectory.section_id
            : data.length > 0
              ? String(data[0].id)
              : "",
          page: 1,
        };
      });

      if (data.length === 0) {
        setStudents(emptyStudentResponse);
      }
    } catch (requestError) {
      setDirectorySections([]);
      setStudents(emptyStudentResponse);
      showToast("error", requestError.message);
    }
  }, [
    directory.program_code,
    directory.semester_number,
    showToast,
  ]);

  const loadStudents = useCallback(async () => {
    if (!directory.section_id) {
      setStudents(emptyStudentResponse);
      return;
    }

    try {
      setIsDirectoryLoading(true);

      const query = new URLSearchParams({
        program_code: directory.program_code,
        semester_number: directory.semester_number,
        section_id: directory.section_id,
        page: String(directory.page),
        page_size: String(directory.page_size),
      });

      if (directory.search) {
        query.set("search", directory.search);
      }

      if (directory.face_status !== "all") {
        query.set("face_status", directory.face_status);
      }

      const response = await fetch(
        `${API_URL}/api/students?${query.toString()}`,
        { cache: "no-store" },
      );

      const data = await readResponse(response);
      setStudents(data);

      if (data.page !== directory.page) {
        setDirectory((currentDirectory) => ({
          ...currentDirectory,
          page: data.page,
        }));
      }
    } catch (requestError) {
      setStudents(emptyStudentResponse);
      showToast("error", requestError.message);
    } finally {
      setIsDirectoryLoading(false);
    }
  }, [directory, showToast]);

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
      } catch (requestError) {
        showToast("error", requestError.message);
      } finally {
        setIsPageLoading(false);
      }
    }

    loadPage();
  }, [showToast]);

  useEffect(() => {
    loadRegistrationSections();
  }, [loadRegistrationSections]);

  useEffect(() => {
    loadDirectorySections();
  }, [loadDirectorySections]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDirectory((currentDirectory) => ({
        ...currentDirectory,
        search: searchInput.trim(),
        page: 1,
      }));
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [searchInput]);

  useEffect(() => {
    if (!isTeacher) {
      setSeatPreview(null);
      return undefined;
    }

    const seatNumber = form.seat_number.trim().toUpperCase();

    if (!/^B\d{11}$/.test(seatNumber)) {
      setSeatPreview(null);
      return undefined;
    }

    const timeout = window.setTimeout(async () => {
      try {
        const query = new URLSearchParams({
          seat_number: seatNumber,
          semester_number: form.semester_number,
        });

        const response = await fetch(
          `${API_URL}/api/students/seat-preview?${query.toString()}`,
          { cache: "no-store" },
        );

        const data = await readResponse(response);
        setSeatPreview(data);
      } catch {
        setSeatPreview(null);
      }
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [form.seat_number, form.semester_number, isTeacher]);

  function updateForm(field, value) {
    setForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }));
  }

  function updateDirectory(field, value) {
    setDirectory((currentDirectory) => ({
      ...currentDirectory,
      [field]: value,
      page: 1,
    }));
  }

  async function handleRegisterStudent(event) {
    event.preventDefault();

    if (!isTeacher) {
      showToast(
        "warning",
        "Viewer accounts cannot register students.",
      );
      return;
    }

    if (!form.section_id) {
      showToast(
        "warning",
        "Create or select a section before registering a student.",
      );
      return;
    }

    try {
      setIsRegistering(true);

      const response = await fetch(`${API_URL}/api/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: form.full_name,
          seat_number: form.seat_number,
          email: form.email || null,
          program_code: form.program_code,
          semester_number: Number(form.semester_number),
          section_id: Number(form.section_id),
        }),
      });

      const data = await readResponse(response);

      setForm((currentForm) => ({
        ...currentForm,
        full_name: "",
        seat_number: "",
        email: "",
      }));
      setSeatPreview(null);

      if (
        directory.program_code === form.program_code &&
        directory.semester_number === form.semester_number &&
        directory.section_id === form.section_id
      ) {
        await loadStudents();
      }

      showToast(
        data.warning ? "warning" : "success",
        data.warning
          ? `${data.message} ${data.warning}`
          : data.message,
        data.warning ? "Student registered with warning" : undefined,
      );
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsRegistering(false);
    }
  }

  const selectedSection = directorySections.find(
    (section) => String(section.id) === directory.section_id,
  );

  const pageNumbers = useMemo(() => {
    const start = Math.max(1, students.page - 2);
    const end = Math.min(students.total_pages, students.page + 2);
    const pages = [];

    for (let page = start; page <= end; page += 1) {
      pages.push(page);
    }

    return pages;
  }, [students.page, students.total_pages]);

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={closeToast} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              SmartFace Administration
            </p>
            <h1 className="mt-1 text-xl font-bold">Student Management</h1>
          </div>

          <div className="flex items-center gap-3">
            {isTeacher ? (
              <Link
                href="/academic"
                className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad] sm:inline-flex"
              >
                Academic Setup
              </Link>
            ) : null}
            <Link
              href="/"
              className="hidden rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-semibold text-white sm:inline-flex"
            >
              Overview
            </Link>
            <UserMenu />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
            {isTeacher ? "One-Time Student Registration" : "Read-Only Student Directory"}
          </p>
          <h2 className="mt-4 max-w-4xl text-3xl font-bold leading-tight md:text-5xl">
            {isTeacher
              ? "Register students once, then manage them by program, semester and section."
              : "Review students by program, semester and section without changing academic or biometric records."}
          </h2>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200 md:text-base">
            {isTeacher
              ? "The directory is separated into academic cohorts and uses server-side pagination, so large student populations remain easy to search and manage."
              : "Viewer access provides the same filtered directory and attendance links while registration, course assignment and face enrollment remain disabled."}
          </p>
        </section>

        {isTeacher ? (
          <>
        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                New Student
              </p>
              <h3 className="mt-2 text-2xl font-bold">
                Register student profile
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Academic-term configuration has been moved to Academic Setup.
              </p>
            </div>
            <Link
              href="/academic"
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
            >
              Academic Calendar
            </Link>
          </div>

          <form
            onSubmit={handleRegisterStudent}
            className="mt-7 grid gap-5 md:grid-cols-2 xl:grid-cols-3"
          >
            <Field label="Full name">
              <input
                value={form.full_name}
                onChange={(event) =>
                  updateForm("full_name", event.target.value)
                }
                placeholder="Student full name"
                required
                className="input-control"
              />
            </Field>

            <Field label="Seat number">
              <input
                value={form.seat_number}
                onChange={(event) =>
                  updateForm(
                    "seat_number",
                    event.target.value.toUpperCase(),
                  )
                }
                placeholder="B23110006177"
                maxLength={12}
                required
                className="input-control uppercase"
              />
            </Field>

            <Field label="Email — optional">
              <input
                type="email"
                value={form.email}
                onChange={(event) =>
                  updateForm("email", event.target.value)
                }
                placeholder="student@example.com"
                className="input-control"
              />
            </Field>

            <Field label="Program">
              <select
                value={form.program_code}
                onChange={(event) =>
                  updateForm("program_code", event.target.value)
                }
                className="input-control"
              >
                {programs.map((program) => (
                  <option key={program.id} value={program.code}>
                    {program.code} — {program.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Current semester">
              <select
                value={form.semester_number}
                onChange={(event) =>
                  updateForm("semester_number", event.target.value)
                }
                className="input-control"
              >
                {semesters.map((semester) => (
                  <option key={semester.id} value={semester.number}>
                    {semester.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Section">
              <select
                value={form.section_id}
                onChange={(event) =>
                  updateForm("section_id", event.target.value)
                }
                required
                className="input-control"
              >
                {registrationSections.length === 0 ? (
                  <option value="">No section available</option>
                ) : null}
                {registrationSections.map((section) => (
                  <option key={section.id} value={section.id}>
                    Section {section.name}
                  </option>
                ))}
              </select>
            </Field>

            {seatPreview ? (
              <div
                className={`md:col-span-2 xl:col-span-3 rounded-2xl border p-4 ${
                  seatPreview.warning
                    ? "border-amber-200 bg-amber-50"
                    : "border-cyan-200 bg-cyan-50"
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <p className="text-sm font-bold text-slate-900">
                    Batch {seatPreview.batch_year}
                  </p>
                  <p className="text-sm text-slate-600">
                    Expected semester:{" "}
                    {seatPreview.expected_semester ?? "Not configured"}
                  </p>
                </div>

                {seatPreview.warning ? (
                  <p className="mt-2 text-sm font-medium text-amber-700">
                    {seatPreview.warning}
                  </p>
                ) : null}

                {!seatPreview.active_term ? (
                  <p className="mt-2 text-sm text-slate-600">
                    Set the active academic term from Academic Setup to enable
                    expected-semester guidance.
                  </p>
                ) : null}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={
                isRegistering ||
                isPageLoading ||
                registrationSections.length === 0
              }
              className="md:col-span-2 xl:col-span-3 h-12 rounded-xl bg-[#173f5f] text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRegistering
                ? "Registering Student..."
                : "Register Student"}
            </button>
          </form>
        </section>

          </>
        ) : (
          <>
        <section className="mt-7 rounded-[24px] border border-cyan-200 bg-cyan-50 p-6 shadow-sm md:p-8">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
            Viewer Read-Only Access
          </p>
          <h3 className="mt-2 text-2xl font-black text-slate-900">
            Student records are available for review.
          </h3>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-cyan-900">
            Registration, academic-course changes and facial enrollment require a Teacher account. Use the directory below to open each student's attendance analytics.
          </p>
        </section>

          </>
        )}

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                Student Directory
              </p>
              <h3 className="mt-2 text-2xl font-bold">
                Students by academic cohort
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Choose a program, semester and section to open its separate
                student list.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">
                Rows per page
              </span>
              <select
                value={directory.page_size}
                onChange={(event) =>
                  updateDirectory("page_size", Number(event.target.value))
                }
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold outline-none focus:border-[#168aad]"
              >
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="50">50</option>
              </select>
            </div>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Program">
              <select
                value={directory.program_code}
                onChange={(event) =>
                  updateDirectory("program_code", event.target.value)
                }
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
                value={directory.semester_number}
                onChange={(event) =>
                  updateDirectory("semester_number", event.target.value)
                }
                className="input-control"
              >
                {semesters.map((semester) => (
                  <option key={semester.id} value={semester.number}>
                    {semester.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Search">
              <input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Name or seat number"
                className="input-control"
              />
            </Field>

            <Field label="Face status">
              <select
                value={directory.face_status}
                onChange={(event) =>
                  updateDirectory("face_status", event.target.value)
                }
                className="input-control"
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="registered">Registered</option>
              </select>
            </Field>
          </div>

          <div className="mt-7 border-t border-slate-200 pt-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              Sections
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {directorySections.map((section) => {
                const isActive =
                  String(section.id) === directory.section_id;

                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() =>
                      updateDirectory("section_id", String(section.id))
                    }
                    className={`rounded-xl px-5 py-2.5 text-sm font-bold transition ${
                      isActive
                        ? "bg-[#173f5f] text-white shadow-md shadow-slate-200"
                        : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-cyan-200 hover:text-[#168aad]"
                    }`}
                  >
                    Section {section.name}
                  </button>
                );
              })}

              {directorySections.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No section exists for this program and semester.
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="Students in Section"
            value={students.summary.total_students}
          />
          <SummaryCard
            label="Face Registered"
            value={students.summary.registered_faces}
          />
          <SummaryCard
            label="Face Pending"
            value={students.summary.pending_faces}
          />
          <SummaryCard
            label="Active Students"
            value={students.summary.active_students}
          />
        </section>

        <section className="mt-7 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5 md:px-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                {directory.program_code} · Semester{" "}
                {directory.semester_number}
              </p>
              <h3 className="mt-1 text-xl font-bold text-slate-900">
                {selectedSection
                  ? `Section ${selectedSection.name} Students`
                  : "Select a section"}
              </h3>
            </div>

            <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-600">
              {students.total} matching student
              {students.total === 1 ? "" : "s"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-6 py-4">Student</th>
                  <th className="px-6 py-4">Seat Number</th>
                  <th className="px-6 py-4">Batch</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Face Status</th>
                  <th className="px-6 py-4 text-right">{isTeacher ? "Management" : "Attendance"}</th>
                </tr>
              </thead>

              <tbody>
                {isDirectoryLoading ? (
                  <tr>
                    <td
                      colSpan="6"
                      className="px-6 py-14 text-center text-sm text-slate-500"
                    >
                      Loading students...
                    </td>
                  </tr>
                ) : students.items.length === 0 ? (
                  <tr>
                    <td
                      colSpan="6"
                      className="px-6 py-14 text-center text-sm text-slate-500"
                    >
                      No students match this section and filter.
                    </td>
                  </tr>
                ) : (
                  students.items.map((student) => (
                    <tr
                      key={student.id}
                      className="border-b border-slate-100 transition hover:bg-slate-50/70"
                    >
                      <td className="px-6 py-4">
                        <p className="font-bold text-slate-900">
                          {student.full_name}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {student.email || "No email provided"}
                        </p>
                      </td>
                      <td className="px-6 py-4 font-medium text-slate-700">
                        {student.seat_number}
                      </td>
                      <td className="px-6 py-4 text-slate-600">
                        {student.batch_year}
                      </td>
                      <td className="px-6 py-4">
                        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold capitalize text-emerald-700">
                          {student.status}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${
                            student.face_status === "registered"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {student.face_status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {isTeacher ? (
                          <div className="flex justify-end gap-2">
                            <Link
                              href={`/students/${student.id}/face-enrollment`}
                              className="inline-flex rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-bold text-[#168aad] transition hover:bg-cyan-100"
                            >
                              {student.face_status === "registered"
                                ? "Review Face"
                                : "Enroll Face"}
                            </Link>
                            <Link
                              href={`/students/${student.id}`}
                              className="inline-flex rounded-lg bg-[#173f5f] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#12334d]"
                            >
                              Manage Courses
                            </Link>
                          </div>
                        ) : (
                          <Link
                            href={`/analytics/students/${student.id}`}
                            className="inline-flex rounded-lg bg-[#173f5f] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#12334d]"
                          >
                            View Attendance
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 px-6 py-5 md:px-8">
            <p className="text-sm text-slate-500">
              {students.total === 0
                ? "No records"
                : `Showing ${(students.page - 1) * students.page_size + 1}–${Math.min(
                    students.page * students.page_size,
                    students.total,
                  )} of ${students.total}`}
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={students.page <= 1 || isDirectoryLoading}
                onClick={() =>
                  setDirectory((currentDirectory) => ({
                    ...currentDirectory,
                    page: currentDirectory.page - 1,
                  }))
                }
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#168aad] hover:text-[#168aad] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              {pageNumbers.map((pageNumber) => (
                <button
                  key={pageNumber}
                  type="button"
                  onClick={() =>
                    setDirectory((currentDirectory) => ({
                      ...currentDirectory,
                      page: pageNumber,
                    }))
                  }
                  className={`h-10 min-w-10 rounded-lg px-3 text-sm font-bold transition ${
                    students.page === pageNumber
                      ? "bg-[#173f5f] text-white"
                      : "border border-slate-200 text-slate-600 hover:border-[#168aad] hover:text-[#168aad]"
                  }`}
                >
                  {pageNumber}
                </button>
              ))}

              <button
                type="button"
                disabled={
                  students.page >= students.total_pages ||
                  isDirectoryLoading
                }
                onClick={() =>
                  setDirectory((currentDirectory) => ({
                    ...currentDirectory,
                    page: currentDirectory.page + 1,
                  }))
                }
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#168aad] hover:text-[#168aad] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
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
