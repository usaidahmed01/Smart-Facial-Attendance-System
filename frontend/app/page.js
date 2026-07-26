"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import UserMenu from "./components/UserMenu";
import { useAuth } from "./components/AuthProvider";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const navigation = [
  { label: "Overview", href: "/", roles: ["teacher", "viewer"], active: true },
  { label: "Students", href: "/students", roles: ["teacher", "viewer"], active: false },
  { label: "Recognition Lab", href: "/recognition", roles: ["teacher"], active: false },
  { label: "Liveness Lab", href: "/liveness", roles: ["teacher"], active: false },
  { label: "Calibration Lab", href: "/calibration", roles: ["teacher"], active: false },
  { label: "Course Catalog", href: "/academic", roles: ["teacher"], active: false },
  { label: "Attendance Sessions", href: "/attendance-sessions", roles: ["teacher"], active: false },
  { label: "Reports", href: "/reports", roles: ["teacher", "viewer"], active: false },
  { label: "Attendance Analytics", href: "/analytics", roles: ["teacher", "viewer"], active: false },
  { label: "Accounts", href: "/users", roles: ["teacher"], active: false },
  { label: "System Center", href: "/system", roles: ["teacher"], active: false },
  { label: "QA Diagnostics", href: "/diagnostics", roles: ["teacher"], active: false },
];

export default function Home() {
  const { user, isTeacher, isViewer } = useAuth();
  const [apiStatus, setApiStatus] = useState("checking");
  const [dashboardStats, setDashboardStats] = useState({
    registeredStudents: 0,
    pendingFaces: 0,
    activeSessions: 0,
    todayAttendance: 0,
  });

  useEffect(() => {
    let isMounted = true;

    async function loadDashboard() {
      try {
        const healthResponse = await fetch(`${API_URL}/api/health`, {
          cache: "no-store",
        });

        if (!healthResponse.ok) {
          throw new Error("API health request failed");
        }

        const healthData = await healthResponse.json();

        if (isMounted) {
          setApiStatus(
            healthData.status === "online" ? "online" : "offline",
          );
        }

        try {
          const [studentsResponse, attendanceResponse] = await Promise.all([
            fetch(`${API_URL}/api/students`, { cache: "no-store" }),
            fetch(`${API_URL}/api/attendance-sessions/summary`, {
              cache: "no-store",
            }),
          ]);

          if (!studentsResponse.ok || !attendanceResponse.ok) {
            throw new Error("Dashboard summary request failed");
          }

          const [studentsData, attendanceData] = await Promise.all([
            studentsResponse.json(),
            attendanceResponse.json(),
          ]);

          if (isMounted) {
            setDashboardStats({
              registeredStudents: studentsData.total || 0,
              pendingFaces: studentsData.pending_faces || 0,
              activeSessions: attendanceData.active_sessions || 0,
              todayAttendance: attendanceData.today_attendance || 0,
            });
          }
        } catch {
          if (isMounted) {
            setDashboardStats({
              registeredStudents: 0,
              pendingFaces: 0,
              activeSessions: 0,
              todayAttendance: 0,
            });
          }
        }
      } catch {
        if (isMounted) {
          setApiStatus("offline");
        }
      }
    }

    loadDashboard();

    return () => {
      isMounted = false;
    };
  }, []);

  const visibleNavigation = useMemo(
    () =>
      navigation.filter((item) =>
        item.roles.includes(user?.role),
      ),
    [user?.role],
  );

  const statusStyles = {
    checking: "bg-amber-50 text-amber-700 ring-amber-200",
    online: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    offline: "bg-red-50 text-red-700 ring-red-200",
  };

  const statusLabels = {
    checking: "Checking API",
    online: "System Online",
    offline: "System Offline",
  };

  const completedFaceProfiles = Math.max(
    dashboardStats.registeredStudents - dashboardStats.pendingFaces,
    0,
  );

  const enrollmentPercentage = dashboardStats.registeredStudents
    ? Math.round(
        (completedFaceProfiles / dashboardStats.registeredStudents) * 100,
      )
    : 0;

  return (
    <main className="min-h-screen bg-[#f3f6fa] text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1700px]">
        <aside className="hidden w-72 shrink-0 flex-col border-r border-slate-200 bg-white px-5 py-6 lg:flex">
          <div className="flex items-center gap-3 px-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#80161B] text-lg font-black text-white shadow-lg shadow-slate-300/70">
              SF
            </div>

            <div>
              <p className="text-lg font-bold tracking-tight text-slate-900">
                SmartFace
              </p>
              <p className="text-xs font-medium text-slate-500">
                AI Attendance System
              </p>
            </div>
          </div>

          <nav className="mt-10 space-y-1.5">
            {visibleNavigation.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  item.active
                    ? "bg-[#80161B] text-white shadow-md shadow-slate-200"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span>{item.label}</span>
                {item.active ? (
                  <span className="h-2 w-2 rounded-full bg-white" />
                ) : null}
              </Link>
            ))}
          </nav>

          <div className="mt-auto rounded-2xl bg-[#80161B] p-4 text-white">
            <p className="text-xs font-black uppercase tracking-[0.15em] text-red-100">
              Signed In
            </p>
            <p className="mt-2 truncate text-sm font-black">
              {user?.full_name || "Loading account"}
            </p>
            <p className="mt-1 truncate text-xs text-slate-300">
              {user?.email}
            </p>
            <span className="mt-3 inline-flex rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ring-1 ring-white/15">
              {user?.role}
            </span>
          </div>

          <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">
              Quick Status
            </p>
            <div className="mt-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-700">
                API connection
              </span>
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  apiStatus === "online"
                    ? "bg-emerald-500"
                    : apiStatus === "offline"
                      ? "bg-red-500"
                      : "bg-amber-500"
                }`}
              />
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Attendance, recognition and reporting modules are connected to
              the local FastAPI backend.
            </p>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex min-h-20 flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-5 py-4 backdrop-blur md:px-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9B2C31]">
                SmartFace Control Center
              </p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">
                Attendance Dashboard
              </h1>
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`hidden rounded-full px-4 py-2 text-xs font-bold ring-1 sm:block ${statusStyles[apiStatus]}`}
              >
                {statusLabels[apiStatus]}
              </div>
              <UserMenu />
            </div>
          </header>

          <div className="p-5 md:p-8">
            {isViewer ? (
              <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4">
                <div>
                  <p className="font-black text-[#80161B]">Viewer read-only mode</p>
                  <p className="mt-1 text-sm text-cyan-800">
                    You can review students, reports and analytics. All operational changes remain Teacher-only.
                  </p>
                </div>
                <Link href="/reports" className="rounded-xl bg-white px-4 py-2.5 text-sm font-black text-[#80161B] ring-1 ring-red-200">
                  Open Reports
                </Link>
              </section>
            ) : null}

            <section className="relative overflow-hidden rounded-[30px] bg-[#80161B] text-white shadow-xl shadow-slate-300/60">
              <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-2xl" />
              <div className="absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-white/5 blur-2xl" />

              <div className="relative grid gap-8 p-7 md:p-10 xl:grid-cols-[1.25fr_0.75fr] xl:items-center">
                <div>
                  <div className="inline-flex rounded-full bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.17em] text-red-100 ring-1 ring-white/15">
                    AI-Powered Classroom Attendance
                  </div>

                  <h2 className="mt-5 max-w-4xl text-3xl font-bold leading-tight md:text-5xl">
                    {isTeacher
                      ? "Run secure attendance sessions with face recognition and liveness verification."
                      : "Review attendance performance with clear, read-only access."}
                  </h2>

                  <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-200 md:text-base">
                    {isTeacher
                      ? "Register students once, verify real identities during class, finalize absentees and monitor shortage risk from one clear workspace."
                      : "Explore the student directory, finalized attendance reports and shortage analytics without changing any university record."}
                  </p>

                  <div className="mt-8 flex flex-wrap gap-3">
                    {isTeacher ? (
                      <>
                        <Link
                          href="/attendance-sessions"
                          className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-black text-[#80161B] transition hover:bg-red-50"
                        >
                          Start Attendance Session
                        </Link>
                        <Link
                          href="/students"
                          className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#80161B] transition hover:bg-red-50"
                        >
                          Register Student
                        </Link>
                      </>
                    ) : (
                      <Link
                        href="/reports"
                        className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-black text-[#80161B] transition hover:bg-red-50"
                      >
                        View Reports
                      </Link>
                    )}

                    <Link
                      href="/analytics"
                      className="inline-flex items-center justify-center rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                    >
                      View Analytics
                    </Link>

                    {isViewer ? (
                      <Link
                        href="/students"
                        className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#80161B]"
                      >
                        Student Directory
                      </Link>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[24px] bg-white/10 p-5 ring-1 ring-white/15 backdrop-blur md:p-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-100">
                        Today&apos;s Snapshot
                      </p>
                      <p className="mt-2 text-lg font-bold">
                        Live system activity
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-400/15 px-3 py-1.5 text-xs font-bold text-emerald-200 ring-1 ring-emerald-300/20">
                      {dashboardStats.activeSessions} active
                    </span>
                  </div>

                  <div className="mt-6 grid grid-cols-2 gap-3">
                    <SnapshotItem
                      label="Attendance marked"
                      value={dashboardStats.todayAttendance}
                    />
                    <SnapshotItem
                      label="Pending face profiles"
                      value={dashboardStats.pendingFaces}
                    />
                  </div>

                  <div className="mt-5 rounded-2xl bg-[#102f47]/70 p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                      <span>Face enrollment readiness</span>
                      <span>{enrollmentPercentage}%</span>
                    </div>
                    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-white transition-all"
                        style={{ width: `${enrollmentPercentage}%` }}
                      />
                    </div>
                    <p className="mt-3 text-xs leading-5 text-slate-300">
                      {completedFaceProfiles} of {dashboardStats.registeredStudents}{" "}
                      students have completed facial enrollment.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatusCard
                label="Registered Students"
                value={dashboardStats.registeredStudents}
                note="Profiles currently stored"
                accent="cyan"
              />
              <StatusCard
                label="Face Ready"
                value={completedFaceProfiles}
                note={`${dashboardStats.pendingFaces} still pending`}
                accent="emerald"
              />
              <StatusCard
                label="Active Sessions"
                value={dashboardStats.activeSessions}
                note="Classes currently collecting attendance"
                accent="amber"
              />
              <StatusCard
                label="Attendance Today"
                value={dashboardStats.todayAttendance}
                note="Verified records marked today"
                accent="violet"
              />
            </section>

            <section className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
              <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#9B2C31]">
                      Core Workflows
                    </p>
                    <h3 className="mt-2 text-2xl font-bold text-slate-900">
                      What would you like to do?
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      The most frequently used classroom and student actions are
                      grouped here for faster access.
                    </p>
                  </div>
                </div>

                {isTeacher ? (
                  <>                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  <WorkflowCard
                    eyebrow="Live Classroom"
                    title="Start attendance"
                    description="Select a course and section, verify students and prevent duplicate check-ins."
                    href="/attendance-sessions"
                    buttonLabel="Open Sessions"
                    featured
                  />

                  <WorkflowCard
                    eyebrow="Student Setup"
                    title="Register and enroll faces"
                    description="Create student profiles, assign courses and complete one-time facial enrollment."
                    href="/students"
                    buttonLabel="Manage Students"
                  />

                  <WorkflowCard
                    eyebrow="Attendance Records"
                    title="Review reports"
                    description="Finalize absentees, export CSV files and review audited attendance corrections."
                    href="/reports"
                    buttonLabel="Open Reports"
                  />

                  <WorkflowCard
                    eyebrow="Attendance Intelligence"
                    title="Check shortage risk"
                    description="Compare course performance and identify students below the required attendance percentage."
                    href="/analytics"
                    buttonLabel="Open Analytics"
                  />
                </div></>
                ) : (
                  <>                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  <WorkflowCard
                    eyebrow="Student Directory"
                    title="Review registered students"
                    description="Browse students by program, semester, section and facial-enrollment status without changing their profiles."
                    href="/students"
                    buttonLabel="Open Students"
                    featured
                  />
                  <WorkflowCard
                    eyebrow="Attendance Records"
                    title="Review finalized reports"
                    description="Inspect present, absent and corrected attendance records and export available CSV reports."
                    href="/reports"
                    buttonLabel="Open Reports"
                  />
                  <WorkflowCard
                    eyebrow="Attendance Intelligence"
                    title="Check shortage risk"
                    description="Compare course performance and identify students below the required attendance percentage."
                    href="/analytics"
                    buttonLabel="Open Analytics"
                  />
                  <WorkflowCard
                    eyebrow="Account Security"
                    title="Manage your account"
                    description="Review your access level and change your SmartFace password."
                    href="/account"
                    buttonLabel="My Account"
                  />
                </div></>
                )}
              </article>

              <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#9B2C31]">
                  System Readiness
                </p>
                <h3 className="mt-2 text-2xl font-bold text-slate-900">
                  Before starting a class
                </h3>

                <div className="mt-6 space-y-3">
                  <ReadinessRow
                    label="Backend API"
                    value={apiStatus === "online" ? "Ready" : "Needs attention"}
                    ready={apiStatus === "online"}
                  />
                  <ReadinessRow
                    label="Facial enrollment"
                    value={`${completedFaceProfiles} ready`}
                    ready={dashboardStats.pendingFaces === 0}
                  />
                  <ReadinessRow
                    label="Open sessions"
                    value={`${dashboardStats.activeSessions} active`}
                    ready={dashboardStats.activeSessions === 0}
                  />
                </div>

                <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-bold text-amber-800">
                    {dashboardStats.pendingFaces > 0
                      ? `${dashboardStats.pendingFaces} student face profile(s) are still pending.`
                      : "All registered student face profiles are ready."}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-amber-700">
                    Students without a completed face profile cannot be
                    recognized during live attendance.
                  </p>
                </div>

                <div className="mt-5 grid gap-2">
                  <Link
                    href={isTeacher ? "/students" : "/analytics"}
                    className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                  >
                    {isTeacher ? "Review Student Readiness" : "Review Attendance Analytics"}
                  </Link>

                  {isTeacher ? (
                    <>
                      <Link
                        href="/system"
                        className="inline-flex w-full items-center justify-center rounded-xl bg-[#80161B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#5A0F13]"
                      >
                        Open System Center
                      </Link>
                      <Link
                        href="/diagnostics"
                        className="inline-flex w-full items-center justify-center rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-[#80161B] transition hover:bg-red-100"
                      >
                        Run QA Diagnostics
                      </Link>
                    </>
                  ) : null}
                </div>
              </article>
            </section>

            {isTeacher ? (
            <section className="mt-6 rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#9B2C31]">
                  Verification Tools
                </p>
                <h3 className="mt-2 text-2xl font-bold text-slate-900">
                  Test the AI pipeline independently
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Use these tools when validating the camera, identity matching,
                  liveness behavior or academic setup.
                </p>
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <ToolCard
                  title="Recognition Lab"
                  description="Test registered-student identification and unknown-person rejection."
                  href="/recognition"
                  label="Test Recognition"
                />
                <ToolCard
                  title="Liveness Lab"
                  description="Test active facial challenges and passive anti-spoofing checks."
                  href="/liveness"
                  label="Test Liveness"
                />
                <ToolCard
                  title="Calibration Lab"
                  description="Measure genuine and impostor scores, estimate errors and apply evidence-based recognition values."
                  href="/calibration"
                  label="Calibrate Recognition"
                />
                <ToolCard
                  title="Academic Setup"
                  description="Manage programs, semesters, sections, courses and the active academic term."
                  href="/academic"
                  label="Open Setup"
                />
              </div>
            </section>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}

function SnapshotItem({ label, value }) {
  return (
    <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/10">
      <p className="text-2xl font-black text-white">{value}</p>
      <p className="mt-1 text-xs leading-5 text-slate-300">{label}</p>
    </div>
  );
}

function StatusCard({ label, value, note, accent }) {
  const accents = {
    cyan: "bg-red-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    violet: "bg-violet-500",
  };

  return (
    <article className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <span
        className={`absolute left-0 top-0 h-full w-1.5 ${accents[accent] || accents.cyan}`}
      />
      <div className="pl-2">
        <p className="text-sm font-semibold text-slate-500">{label}</p>
        <p className="mt-3 text-3xl font-black tracking-tight text-slate-900">
          {value}
        </p>
        <p className="mt-2 text-xs leading-5 text-slate-400">{note}</p>
      </div>
    </article>
  );
}

function WorkflowCard({
  eyebrow,
  title,
  description,
  href,
  buttonLabel,
  featured = false,
}) {
  return (
    <article
      className={`rounded-2xl border p-5 transition hover:-translate-y-0.5 hover:shadow-md ${
        featured
          ? "border-[#80161B] bg-[#80161B] text-white"
          : "border-slate-200 bg-slate-50/70 text-slate-900"
      }`}
    >
      <p
        className={`text-xs font-bold uppercase tracking-[0.16em] ${
          featured ? "text-red-100" : "text-[#9B2C31]"
        }`}
      >
        {eyebrow}
      </p>
      <h4 className="mt-3 text-lg font-bold">{title}</h4>
      <p
        className={`mt-2 min-h-16 text-sm leading-6 ${
          featured ? "text-slate-200" : "text-slate-500"
        }`}
      >
        {description}
      </p>
      <Link
        href={href}
        className={`mt-5 inline-flex rounded-xl px-4 py-2.5 text-sm font-bold transition ${
          featured
            ? "bg-white text-[#80161B] hover:bg-red-50"
            : "bg-white text-[#80161B] ring-1 ring-slate-200 hover:bg-slate-100"
        }`}
      >
        {buttonLabel}
      </Link>
    </article>
  );
}

function ReadinessRow({ label, value, ready }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
      <div className="flex items-center gap-3">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            ready ? "bg-emerald-500" : "bg-amber-500"
          }`}
        />
        <span className="text-sm font-semibold text-slate-700">{label}</span>
      </div>
      <span className="text-xs font-bold text-slate-500">{value}</span>
    </div>
  );
}

function ToolCard({ title, description, href, label }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 transition hover:border-red-200 hover:bg-red-50/40">
      <h4 className="text-lg font-bold text-slate-900">{title}</h4>
      <p className="mt-2 min-h-14 text-sm leading-6 text-slate-500">
        {description}
      </p>
      <Link
        href={href}
        className="mt-5 inline-flex text-sm font-bold text-[#9B2C31] transition hover:text-[#80161B]"
      >
        {label} →
      </Link>
    </article>
  );
}
