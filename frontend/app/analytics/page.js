"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Toast from "../components/Toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

const initialFilters = {
  programCode: "",
  semesterNumber: "",
  sectionId: "",
  courseId: "",
  dateFrom: "",
  dateTo: "",
  threshold: "75",
  search: "",
  studentStatus: "shortage",
  pageSize: "10",
};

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

export default function AttendanceAnalyticsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const [filterOptions, setFilterOptions] = useState({
    programs: [],
    semesters: [],
    sections: [],
    courses: [],
  });
  const [overview, setOverview] = useState({
    summary: {},
    trend: [],
    program_breakdown: [],
    risk_distribution: {},
    recent_sessions: [],
  });
  const [courses, setCourses] = useState([]);
  const [studentsData, setStudentsData] = useState({
    items: [],
    page: 1,
    total_pages: 1,
    total: 0,
    summary: {},
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const commonQuery = useMemo(() => {
    const params = new URLSearchParams();

    if (filters.programCode) params.set("program_code", filters.programCode);
    if (filters.semesterNumber) params.set("semester_number", filters.semesterNumber);
    if (filters.sectionId) params.set("section_id", filters.sectionId);
    if (filters.courseId) params.set("course_id", filters.courseId);
    if (filters.dateFrom) params.set("date_from", filters.dateFrom);
    if (filters.dateTo) params.set("date_to", filters.dateTo);

    params.set("threshold", filters.threshold || "75");
    return params;
  }, [
    filters.programCode,
    filters.semesterNumber,
    filters.sectionId,
    filters.courseId,
    filters.dateFrom,
    filters.dateTo,
    filters.threshold,
  ]);

  const studentQuery = useMemo(() => {
    const params = new URLSearchParams(commonQuery);

    if (filters.search.trim()) params.set("search", filters.search.trim());
    params.set("status", filters.studentStatus);
    params.set("page", String(page));
    params.set("page_size", filters.pageSize);

    return params.toString();
  }, [
    commonQuery,
    filters.search,
    filters.studentStatus,
    filters.pageSize,
    page,
  ]);

  const visibleSections = useMemo(() => {
    return filterOptions.sections.filter((section) => {
      if (filters.programCode && section.program_code !== filters.programCode) {
        return false;
      }

      if (
        filters.semesterNumber &&
        String(section.semester_number) !== filters.semesterNumber
      ) {
        return false;
      }

      return true;
    });
  }, [filterOptions.sections, filters.programCode, filters.semesterNumber]);

  const visibleCourses = useMemo(() => {
    return filterOptions.courses.filter((course) => {
      if (
        filters.programCode &&
        !course.program_codes.includes(filters.programCode)
      ) {
        return false;
      }

      if (
        filters.semesterNumber &&
        !course.semester_numbers.includes(Number(filters.semesterNumber))
      ) {
        return false;
      }

      if (
        filters.sectionId &&
        !course.section_ids.includes(Number(filters.sectionId))
      ) {
        return false;
      }

      return true;
    });
  }, [
    filterOptions.courses,
    filters.programCode,
    filters.semesterNumber,
    filters.sectionId,
  ]);

  const loadFilterOptions = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/attendance-analytics/filters`, {
        cache: "no-store",
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.detail || "Analytics filters could not be loaded.");
      }

      setFilterOptions(payload);
    } catch (error) {
      setToast({
        type: "error",
        title: "Filters unavailable",
        message: error.message,
      });
    }
  }, []);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);

    try {
      const query = commonQuery.toString();

      const [overviewResponse, coursesResponse, studentsResponse] =
        await Promise.all([
          fetch(`${API_URL}/api/attendance-analytics/overview?${query}`, {
            cache: "no-store",
          }),
          fetch(`${API_URL}/api/attendance-analytics/courses?${query}`, {
            cache: "no-store",
          }),
          fetch(`${API_URL}/api/attendance-analytics/students?${studentQuery}`, {
            cache: "no-store",
          }),
        ]);

      const [overviewPayload, coursesPayload, studentsPayload] =
        await Promise.all([
          overviewResponse.json(),
          coursesResponse.json(),
          studentsResponse.json(),
        ]);

      if (!overviewResponse.ok) {
        throw new Error(
          overviewPayload.detail || "Attendance analytics could not be loaded.",
        );
      }

      if (!coursesResponse.ok) {
        throw new Error(
          coursesPayload.detail || "Course analytics could not be loaded.",
        );
      }

      if (!studentsResponse.ok) {
        throw new Error(
          studentsPayload.detail || "Student analytics could not be loaded.",
        );
      }

      setOverview(overviewPayload);
      setCourses(coursesPayload.items || []);
      setStudentsData(studentsPayload);
    } catch (error) {
      setToast({
        type: "error",
        title: "Analytics unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [commonQuery, studentQuery]);

  useEffect(() => {
    loadFilterOptions();
  }, [loadFilterOptions]);

  useEffect(() => {
    const timer = window.setTimeout(loadAnalytics, 250);
    return () => window.clearTimeout(timer);
  }, [loadAnalytics]);

  function updateFilter(key, value) {
    setFilters((current) => {
      const next = { ...current, [key]: value };

      if (key === "programCode") {
        next.sectionId = "";
        next.courseId = "";
      }

      if (key === "semesterNumber") {
        next.sectionId = "";
        next.courseId = "";
      }

      if (key === "sectionId") {
        next.courseId = "";
      }

      return next;
    });

    setPage(1);
  }

  function resetFilters() {
    setFilters(initialFilters);
    setPage(1);
  }

  const summary = overview.summary || {};
  const risk = overview.risk_distribution || {};
  const rules = overview.rules || {};

  const shortageExportUrl = useMemo(() => {
    return `${API_URL}/api/attendance-analytics/shortage/export.csv?${commonQuery.toString()}`;
  }, [commonQuery]);

  return (
    <main className="min-h-screen text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="page-header">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-8">
          <div>
            <p className="eyebrow">
              Attendance Intelligence
            </p>
            <h1 className="mt-1 text-2xl font-bold">Analytics & Shortage Alerts</h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/"
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Overview
            </Link>
            <Link
              href="/reports"
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Reports
            </Link>
            <Link
              href="/attendance-sessions"
              className="rounded-xl btn-primary px-4 py-2.5 text-sm font-bold text-white"
            >
              Attendance Sessions
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] px-5 py-7 md:px-8">
        <section className="overflow-hidden rounded-[28px] hero p-7 text-white md:p-9">
          <div className="grid gap-8 xl:grid-cols-[1.25fr_0.75fr] xl:items-end">
            <div>
              <p className="eyebrow eyebrow-light">
                Closed-session analytics
              </p>
              <h2 className="mt-3 max-w-4xl text-3xl font-bold leading-tight md:text-4xl">
                Find attendance risk before it becomes an academic shortage.
              </h2>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-200">
                Percentages are calculated from finalized present and absent
                records in closed sessions. Active sessions are intentionally
                excluded so incomplete attendance does not distort the result.
              </p>
            </div>

            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
              <label className="eyebrow eyebrow-light">
                Required attendance
              </label>
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={filters.threshold}
                  onChange={(event) => updateFilter("threshold", event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-2xl font-bold text-white outline-none placeholder:text-white/50 focus:border-red-200"
                />
                <span className="text-2xl font-bold text-red-100">%</span>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-300">
                Students below this percentage appear in the shortage list.
              </p>
            </div>
          </div>
        </section>

        <section className="card mt-6 p-5 md:p-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Program">
              <select
                value={filters.programCode}
                onChange={(event) => updateFilter("programCode", event.target.value)}
                className="field-control"
              >
                <option value="">All programs</option>
                {filterOptions.programs.map((program) => (
                  <option key={program.id} value={program.code}>
                    {program.code} — {program.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Semester">
              <select
                value={filters.semesterNumber}
                onChange={(event) =>
                  updateFilter("semesterNumber", event.target.value)
                }
                className="field-control"
              >
                <option value="">All semesters</option>
                {filterOptions.semesters.map((semester) => (
                  <option key={semester.id} value={semester.number}>
                    Semester {semester.number}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Section">
              <select
                value={filters.sectionId}
                onChange={(event) => updateFilter("sectionId", event.target.value)}
                className="field-control"
              >
                <option value="">All sections</option>
                {visibleSections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.program_code} · Semester {section.semester_number} ·{" "}
                    {section.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Course">
              <select
                value={filters.courseId}
                onChange={(event) => updateFilter("courseId", event.target.value)}
                className="field-control"
              >
                <option value="">All courses</option>
                {visibleCourses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} — {course.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="From date">
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(event) => updateFilter("dateFrom", event.target.value)}
                className="field-control"
              />
            </Field>

            <Field label="To date">
              <input
                type="date"
                value={filters.dateTo}
                onChange={(event) => updateFilter("dateTo", event.target.value)}
                className="field-control"
              />
            </Field>

            <div className="flex items-end gap-2 md:col-span-2">
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
              >
                Reset filters
              </button>

              <a
                href={shortageExportUrl}
                className="rounded-xl btn-primary px-5 py-3 text-sm font-bold text-white"
              >
                Export shortage CSV
              </a>
            </div>
          </div>
        </section>

        {summary.long_absence_students > 0 ? (
          <section className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">
            <strong>
              {summary.long_absence_students} student(s) were absent from every
              class for 15 days or more.
            </strong>{" "}
            Under University of Karachi rules, 15 consecutive days of absence
            without information cancels admission. Contact these students and
            their Chairperson.{" "}
            <button
              type="button"
              onClick={() => updateFilter("studentStatus", "long_absence")}
              className="font-bold underline"
            >
              Show them
            </button>
          </section>
        ) : null}

        {summary.unfinalized_sessions > 0 ? (
          <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
            <strong>{summary.unfinalized_sessions} closed session(s)</strong>{" "}
            currently have no stored attendance records. Open their reports and
            use <strong>Finalize Absentees</strong> before relying on complete analytics.
          </section>
        ) : null}

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            label="Closed Sessions"
            value={summary.closed_sessions || 0}
            note="Included by current filters"
          />
          <MetricCard
            label="Overall Attendance"
            value={`${summary.attendance_rate || 0}%`}
            note={`${summary.present_records || 0} present records`}
          />
          <MetricCard
            label="Students Analyzed"
            value={summary.students_with_records || 0}
            note="Students with finalized records"
          />
          <MetricCard
            label="Shortage Students"
            value={summary.shortage_students || 0}
            note={`Below ${filters.threshold || 75}%`}
            tone="danger"
          />
          <MetricCard
            label="Eligible for Exam"
            value={summary.on_track_students || 0}
            note="Meeting required attendance"
            tone="success"
          />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[1.45fr_0.55fr]">
          <article className="card p-5 md:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">
                  Attendance Trend
                </p>
                <h3 className="mt-2 text-xl font-bold">
                  Recent closed-session dates
                </h3>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500">
                Last {overview.trend?.length || 0} dates
              </span>
            </div>

            {loading ? (
              <LoadingBlock />
            ) : overview.trend?.length ? (
              <div className="mt-8">
                <div className="flex h-64 items-end gap-2 overflow-x-auto pb-2">
                  {overview.trend.map((item) => (
                    <div
                      key={item.date}
                      className="flex min-w-[54px] flex-1 flex-col items-center"
                    >
                      <span className="mb-2 text-xs font-bold text-slate-700">
                        {item.attendance_rate}%
                      </span>
                      <div className="flex h-48 w-full items-end rounded-xl bg-slate-100 p-1.5">
                        <div
                          className="w-full rounded-lg bg-[#9B2C31] transition-all"
                          style={{
                            height: `${Math.max(item.attendance_rate, 4)}%`,
                          }}
                        />
                      </div>
                      <span className="mt-2 text-[11px] font-semibold text-slate-500">
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState message="No finalized attendance data matches the selected filters." />
            )}
          </article>

          <article className="card p-5 md:p-7">
            <p className="eyebrow">
              Student Risk
            </p>
            <h3 className="mt-2 text-xl font-bold">Risk distribution</h3>

            <div className="mt-6 space-y-3">
              <RiskRow
                label="Excellent"
                value={risk.excellent || 0}
                className="bg-emerald-50 text-emerald-700 ring-emerald-200"
              />
              <RiskRow
                label="Eligible for exam"
                value={risk.on_track || 0}
                className="bg-sky-50 text-sky-700 ring-sky-200"
              />
              <RiskRow
                label={`Needs condonation (${rules.condonation_floor ?? 60}% to under ${rules.required_percentage ?? 75}%)`}
                value={risk.warning || 0}
                className="bg-amber-50 text-amber-700 ring-amber-200"
              />
              <RiskRow
                label={`Detained (below ${rules.condonation_floor ?? 60}%)`}
                value={risk.critical || 0}
                className="bg-red-50 text-red-700 ring-red-200"
              />
            </div>

            <p className="mt-6 text-xs leading-5 text-slate-500">
              University of Karachi rules: at least{" "}
              {rules.required_percentage ?? 75}% attendance in each course is
              needed to sit the final exam. The Dean can condone a shortage
              down to {rules.condonation_floor ?? 60}%; below that the student is
              detained, which counts as failing the course.
            </p>
          </article>
        </section>

        <section className="card mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5 md:px-7">
            <div>
              <p className="eyebrow">
                Course Performance
              </p>
              <h3 className="mt-1 text-xl font-bold">
                Course and section attendance
              </h3>
            </div>
            <span className="text-sm font-semibold text-slate-500">
              {courses.length} result(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4 md:px-7">Course</th>
                  <th className="px-5 py-4">Cohort</th>
                  <th className="px-5 py-4">Sessions</th>
                  <th className="px-5 py-4">Attendance</th>
                  <th className="px-5 py-4">At Risk</th>
                  <th className="px-5 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="px-5 py-12 text-center text-sm text-slate-500">
                      Loading course analytics…
                    </td>
                  </tr>
                ) : courses.length ? (
                  courses.map((course) => (
                    <tr key={`${course.course_id}-${course.section_id}`}>
                      <td className="px-5 py-4 md:px-7">
                        <p className="font-bold text-slate-900">{course.course_code}</p>
                        <p className="mt-1 max-w-sm text-sm text-slate-500">
                          {course.course_name}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {course.program_code} · Semester {course.semester_number}
                        <br />
                        Section {course.section_name}
                      </td>
                      <td className="px-5 py-4 text-sm font-semibold text-slate-700">
                        {course.total_sessions}
                      </td>
                      <td className="px-5 py-4">
                        <div className="min-w-40">
                          <div className="flex justify-between text-xs font-semibold text-slate-600">
                            <span>{course.attendance_rate}%</span>
                            <span>{course.present_records}/{course.total_records}</span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#9B2C31]"
                              style={{ width: `${course.attendance_rate}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-sm font-bold text-red-600">
                        {course.at_risk_students}
                      </td>
                      <td className="px-5 py-4">
                        <StatusBadge status={course.analytics_status} />
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="6">
                      <EmptyState message="No course analytics are available for these filters." />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card mt-6">
          <div className="border-b border-slate-100 px-5 py-5 md:px-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="eyebrow">
                  Student Shortage Watch
                </p>
                <h3 className="mt-1 text-xl font-bold">
                  Students requiring attention
                </h3>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={filters.search}
                  onChange={(event) => updateFilter("search", event.target.value)}
                  placeholder="Search name or seat number"
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#9B2C31]"
                />
                <select
                  value={filters.studentStatus}
                  onChange={(event) =>
                    updateFilter("studentStatus", event.target.value)
                  }
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#9B2C31]"
                >
                  <option value="shortage">All shortage students</option>
                  <option value="critical">Detained only</option>
                  <option value="warning">Needs condonation only</option>
                  <option value="long_absence">Absent 15+ days in a row</option>
                  <option value="on_track">Eligible for exam</option>
                  <option value="excellent">Excellent</option>
                  <option value="all">All students</option>
                </select>
                <select
                  value={filters.pageSize}
                  onChange={(event) => updateFilter("pageSize", event.target.value)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#9B2C31]"
                >
                  <option value="10">10 rows</option>
                  <option value="20">20 rows</option>
                  <option value="50">50 rows</option>
                </select>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4 md:px-7">Student</th>
                  <th className="px-5 py-4">Academic Group</th>
                  <th className="px-5 py-4">Present / Total</th>
                  <th className="px-5 py-4">Attendance</th>
                  <th className="px-5 py-4">Recovery</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="7" className="px-5 py-12 text-center text-sm text-slate-500">
                      Loading student analytics…
                    </td>
                  </tr>
                ) : studentsData.items?.length ? (
                  studentsData.items.map((student) => (
                    <tr key={student.student_id}>
                      <td className="px-5 py-4 md:px-7">
                        <p className="font-bold text-slate-900">{student.full_name}</p>
                        <p className="mt-1 text-sm text-slate-500">{student.seat_number}</p>
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {student.program_code} · Semester {student.semester_number}
                        <br />
                        Section {student.section_name}
                      </td>
                      <td className="px-5 py-4 text-sm font-semibold text-slate-700">
                        {student.present_sessions}/{student.total_sessions}
                        <p className="mt-1 text-xs font-normal text-slate-400">
                          {student.absent_sessions} absent
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <p className="text-lg font-bold text-slate-900">
                          {student.attendance_rate}%
                        </p>
                        {student.shortage_points > 0 ? (
                          <p className="mt-1 text-xs font-semibold text-red-600">
                            {student.shortage_points} points short
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {student.sessions_needed_to_recover > 0 ? (
                          <>
                            <strong className="text-slate-900">
                              {student.sessions_needed_to_recover}
                            </strong>{" "}
                            consecutive present
                          </>
                        ) : (
                          "Requirement met"
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <StatusBadge status={student.analytics_status} />
                        {student.courses_detained > 0 ? (
                          <p className="mt-1.5 text-xs font-semibold text-red-600">
                            Detained in {student.courses_detained} of{" "}
                            {student.courses_total} course(s)
                          </p>
                        ) : student.courses_condonable > 0 ? (
                          <p className="mt-1.5 text-xs font-semibold text-amber-700">
                            {student.courses_condonable} course(s) need condonation
                          </p>
                        ) : null}
                        {student.long_absence_alert ? (
                          <p className="mt-1.5 inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                            Absent {student.longest_absence_streak_days} days in a row
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link
                          href={`/analytics/students/${student.student_id}`}
                          className="inline-flex rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
                        >
                          View details
                        </Link>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7">
                      <EmptyState message="No students match the selected attendance criteria." />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 md:px-7">
            <p className="text-sm text-slate-500">
              Page {studentsData.page || 1} of {studentsData.total_pages || 1} ·{" "}
              {studentsData.total || 0} student(s)
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={(studentsData.page || 1) <= 1}
                onClick={() => setPage((current) => Math.max(current - 1, 1))}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={
                  (studentsData.page || 1) >= (studentsData.total_pages || 1)
                }
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-5 lg:grid-cols-2">
          <article className="card p-6">
            <p className="eyebrow">
              Program Comparison
            </p>
            <h3 className="mt-2 text-xl font-bold">Attendance by program</h3>

            <div className="mt-6 space-y-4">
              {overview.program_breakdown?.length ? (
                overview.program_breakdown.map((program) => (
                  <div key={program.program_code}>
                    <div className="flex justify-between text-sm">
                      <span className="font-bold text-slate-800">
                        {program.program_code}
                      </span>
                      <span className="font-semibold text-slate-600">
                        {program.attendance_rate}%
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#80161B]"
                        style={{ width: `${program.attendance_rate}%` }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState message="Program comparison will appear after closed attendance sessions exist." />
              )}
            </div>
          </article>

          <article className="card p-6">
            <p className="eyebrow">
              Recent Sessions
            </p>
            <h3 className="mt-2 text-xl font-bold">Latest finalized activity</h3>

            <div className="mt-5 space-y-3">
              {overview.recent_sessions?.length ? (
                overview.recent_sessions.map((session) => (
                  <Link
                    key={session.id}
                    href={`/reports/${session.id}`}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-slate-100 p-4 transition hover:border-red-200 hover:bg-red-50/40"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {session.course_code} · Section {session.section_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {session.session_date} · {session.present} present ·{" "}
                        {session.absent} absent
                      </p>
                    </div>
                    <span className="text-lg font-bold text-[#9B2C31]">
                      {session.attendance_rate}%
                    </span>
                  </Link>
                ))
              ) : (
                <EmptyState message="No recent finalized sessions match the selected filters." />
              )}
            </div>
          </article>
        </section>
      </div>

      <style jsx global>{`
        .field-control {
          width: 100%;
          border-radius: 0.75rem;
          border: 1px solid rgb(226 232 240);
          background: white;
          padding: 0.75rem 1rem;
          font-size: 0.875rem;
          color: rgb(30 41 59);
          outline: none;
          transition: border-color 160ms ease, box-shadow 160ms ease;
        }

        .field-control:focus {
          border-color: #9B2C31;
          box-shadow: 0 0 0 3px rgb(128 22 27 / 0.12);
        }
      `}</style>
    </main>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function MetricCard({ label, value, note, tone = "default" }) {
  const toneClass =
    tone === "danger"
      ? "border-red-200 bg-red-50/60"
      : tone === "success"
        ? "border-emerald-200 bg-emerald-50/60"
        : "border-slate-200 bg-white";

  return (
    <article className={`rounded-2xl border p-5 shadow-sm ${toneClass}`}>
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-2 text-xs text-slate-400">{note}</p>
    </article>
  );
}

function RiskRow({ label, value, className }) {
  return (
    <div
      className={`flex items-center justify-between rounded-xl px-4 py-3 ring-1 ${className}`}
    >
      <span className="text-sm font-bold">{label}</span>
      <span className="text-lg font-black">{value}</span>
    </div>
  );
}

function StatusBadge({ status }) {
  const meta = statusMeta[status] || statusMeta.warning;

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ring-1 ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function LoadingBlock() {
  return (
    <div className="mt-6 flex h-64 items-center justify-center rounded-2xl bg-slate-50 text-sm font-semibold text-slate-500">
      Loading analytics…
    </div>
  );
}

function EmptyState({ message }) {
  return (
    <div className="px-5 py-12 text-center text-sm leading-6 text-slate-500">
      {message}
    </div>
  );
}
