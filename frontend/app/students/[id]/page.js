"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Toast from "../../components/Toast";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

async function readResponse(response) {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.detail || "The request could not be completed.",
    );
  }

  return data;
}

const emptyData = {
  student: null,
  regular_curriculum: [],
  catalog: [],
  enrollments: [],
  summary: {
    standard_courses: 0,
    assigned_courses: 0,
    additional_courses: 0,
  },
};

export default function StudentCoursePage() {
  const params = useParams();
  const studentId = params.id;

  const [data, setData] = useState(emptyData);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isAssigningStandard, setIsAssigningStandard] = useState(false);
  const [isAddingCourse, setIsAddingCourse] = useState(false);
  const [removingEnrollmentId, setRemovingEnrollmentId] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => {
    setToast(null);
  }, []);

  const loadEnrollmentData = useCallback(async () => {
    if (!studentId) {
      return;
    }

    try {
      const response = await fetch(
        `${API_URL}/api/students/${studentId}/course-enrollment`,
        { cache: "no-store" },
      );

      const responseData = await readResponse(response);
      setData(responseData);

      const availableCourses = responseData.catalog.filter(
        (course) => !course.is_enrolled,
      );

      setSelectedCourseId((currentValue) => {
        const currentStillAvailable = availableCourses.some(
          (course) => String(course.id) === currentValue,
        );

        if (currentStillAvailable) {
          return currentValue;
        }

        return availableCourses.length > 0
          ? String(availableCourses[0].id)
          : "";
      });
    } catch (requestError) {
      setData(emptyData);
      showToast("error", requestError.message);
    } finally {
      setIsLoading(false);
    }
  }, [studentId, showToast]);

  useEffect(() => {
    loadEnrollmentData();
  }, [loadEnrollmentData]);

  const availableAdditionalCourses = useMemo(
    () => data.catalog.filter((course) => !course.is_enrolled),
    [data.catalog],
  );

  const groupedCourseOptions = useMemo(() => {
    return availableAdditionalCourses.reduce((groups, course) => {
      const semesterKey = String(course.semester_number);

      if (!groups[semesterKey]) {
        groups[semesterKey] = [];
      }

      groups[semesterKey].push(course);
      return groups;
    }, {});
  }, [availableAdditionalCourses]);

  async function assignStandardCurriculum() {
    try {
      setIsAssigningStandard(true);

      const response = await fetch(
        `${API_URL}/api/students/${studentId}/courses/standard`,
        { method: "POST" },
      );

      const responseData = await readResponse(response);
      await loadEnrollmentData();

      showToast(
        "success",
        `${responseData.message} ${responseData.created} new course(s) assigned.`,
      );
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsAssigningStandard(false);
    }
  }

  async function addAdditionalCourse(event) {
    event.preventDefault();

    if (!selectedCourseId) {
      showToast("warning", "Select a course first.");
      return;
    }

    try {
      setIsAddingCourse(true);

      const response = await fetch(
        `${API_URL}/api/students/${studentId}/courses/additional`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            course_id: Number(selectedCourseId),
          }),
        },
      );

      const responseData = await readResponse(response);
      await loadEnrollmentData();
      showToast("success", responseData.message);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsAddingCourse(false);
    }
  }

  async function removeCourse(enrollmentId) {
    const shouldRemove = window.confirm(
      "Remove this course assignment from the student?",
    );

    if (!shouldRemove) {
      return;
    }

    try {
      setRemovingEnrollmentId(enrollmentId);

      const response = await fetch(
        `${API_URL}/api/students/${studentId}/courses/${enrollmentId}`,
        { method: "DELETE" },
      );

      const responseData = await readResponse(response);
      await loadEnrollmentData();
      showToast("success", responseData.message);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setRemovingEnrollmentId(null);
    }
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <p className="text-sm font-semibold text-slate-500">
          Loading student course information...
        </p>
      </main>
    );
  }

  if (!data.student) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <Toast toast={toast} onClose={closeToast} />
        <div className="text-center">
          <p className="font-bold text-slate-900">
            Student could not be loaded.
          </p>
          <Link
            href="/students"
            className="mt-4 inline-flex text-sm font-bold text-[#168aad]"
          >
            Back to Students
          </Link>
        </div>
      </main>
    );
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
            <h1 className="mt-1 text-xl font-bold">
              Student Course Assignment
            </h1>
          </div>

          <div className="flex gap-3">
            <Link
              href="/students"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
            >
              Students
            </Link>
            <Link
              href="/"
              className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Overview
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
            Student Academic Profile
          </p>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="text-3xl font-bold md:text-5xl">
                {data.student.full_name}
              </h2>
              <p className="mt-3 text-sm text-slate-200 md:text-base">
                {data.student.seat_number} · {data.student.program_code} ·
                Semester {data.student.semester_number} · Section{" "}
                {data.student.section_name}
              </p>
            </div>

            <span className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-wide ring-1 ring-white/20">
              Face {data.student.face_status}
            </span>
          </div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <SummaryCard
            label="Standard Curriculum"
            value={data.summary.standard_courses}
          />
          <SummaryCard
            label="Assigned Courses"
            value={data.summary.assigned_courses}
          />
          <SummaryCard
            label="Additional / Repeat"
            value={data.summary.additional_courses}
          />
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[1.3fr_0.8fr]">
          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Standard Curriculum
                </p>
                <h3 className="mt-2 text-2xl font-bold">
                  Semester {data.student.semester_number} courses
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Assign all regular courses defined for this program and
                  semester.
                </p>
              </div>

              <button
                type="button"
                onClick={assignStandardCurriculum}
                disabled={isAssigningStandard}
                className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAssigningStandard
                  ? "Assigning..."
                  : "Assign Standard Curriculum"}
              </button>
            </div>

            <div className="mt-7 grid gap-4 md:grid-cols-2">
              {data.regular_curriculum.map((course) => (
                <article
                  key={course.id}
                  className={`rounded-2xl border p-5 ${
                    course.is_enrolled
                      ? "border-emerald-200 bg-emerald-50/60"
                      : "border-slate-200 bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="rounded-lg bg-[#173f5f] px-3 py-1.5 text-xs font-bold text-white">
                      {course.code}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        course.is_enrolled
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {course.is_enrolled ? "Assigned" : "Not Assigned"}
                    </span>
                  </div>
                  <h4 className="mt-4 font-bold leading-6">
                    {course.name}
                  </h4>
                </article>
              ))}

              {data.regular_curriculum.length === 0 ? (
                <EmptyState message="No standard curriculum is available for this program and semester." />
              ) : null}
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              Flexible Enrollment
            </p>
            <h3 className="mt-2 text-2xl font-bold">
              Add additional or repeat course
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Select any available course from the student&apos;s program. No
              complex backlog blocking is applied.
            </p>

            <form onSubmit={addAdditionalCourse} className="mt-6">
              <label className="block">
                <span className="text-sm font-semibold text-slate-700">
                  Select course
                </span>
                <select
                  value={selectedCourseId}
                  onChange={(event) =>
                    setSelectedCourseId(event.target.value)
                  }
                  disabled={availableAdditionalCourses.length === 0}
                  className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium outline-none transition focus:border-[#168aad] focus:ring-4 focus:ring-cyan-100 disabled:bg-slate-100"
                >
                  {availableAdditionalCourses.length === 0 ? (
                    <option value="">
                      All available courses are assigned
                    </option>
                  ) : null}

                  {Object.entries(groupedCourseOptions).map(
                    ([semesterNumber, courses]) => (
                      <optgroup
                        key={semesterNumber}
                        label={`Semester ${semesterNumber}`}
                      >
                        {courses.map((course) => (
                          <option key={course.id} value={course.id}>
                            {course.code} — {course.name}
                          </option>
                        ))}
                      </optgroup>
                    ),
                  )}
                </select>
              </label>

              <button
                type="submit"
                disabled={isAddingCourse || !selectedCourseId}
                className="mt-4 h-12 w-full rounded-xl bg-[#173f5f] text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAddingCourse ? "Adding Course..." : "Add Course"}
              </button>
            </form>

            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-800">
                Simplified repeat-course rule
              </p>
              <p className="mt-2 text-xs leading-5 text-amber-700">
                Adding an older course does not change the student&apos;s
                current semester. It is stored only as an additional course
                assignment.
              </p>
            </div>
          </section>
        </div>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                Current Enrollments
              </p>
              <h3 className="mt-2 text-2xl font-bold">Assigned courses</h3>
            </div>
            <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-600">
              {data.enrollments.length} assigned
            </span>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.enrollments.map((enrollment) => (
              <article
                key={enrollment.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="rounded-lg bg-[#173f5f] px-3 py-1.5 text-xs font-bold text-white">
                    {enrollment.code}
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
                      enrollment.enrollment_type === "additional"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {enrollment.enrollment_type === "additional"
                      ? "Additional"
                      : "Regular"}
                  </span>
                </div>

                <h4 className="mt-4 font-bold leading-6">
                  {enrollment.name}
                </h4>
                <p className="mt-2 text-xs text-slate-500">
                  Catalog semester: {enrollment.semester_number ?? "Unknown"}
                </p>

                <button
                  type="button"
                  onClick={() => removeCourse(enrollment.id)}
                  disabled={removingEnrollmentId === enrollment.id}
                  className="mt-5 text-sm font-bold text-red-600 transition hover:text-red-700 disabled:opacity-50"
                >
                  {removingEnrollmentId === enrollment.id
                    ? "Removing..."
                    : "Remove Assignment"}
                </button>
              </article>
            ))}

            {data.enrollments.length === 0 ? (
              <EmptyState
                message="No courses have been assigned to this student yet."
                wide
              />
            ) : null}
          </div>
        </section>
      </div>
    </main>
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

function EmptyState({ message, wide = false }) {
  return (
    <div
      className={`${
        wide ? "md:col-span-2 xl:col-span-3" : "md:col-span-2"
      } rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500`}
    >
      {message}
    </div>
  );
}
