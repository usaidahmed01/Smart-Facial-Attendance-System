"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const navigation = [
  {
    label: "Overview",
    href: "/",
    available: true,
    active: true,
  },
  {
    label: "Students",
    href: "/students",
    available: true,
    active: false,
  },
  {
    label: "Recognition Lab",
    href: "/recognition",
    available: true,
    active: false,
  },
  {
    label: "Liveness Lab",
    href: "/liveness",
    available: true,
    active: false,
  },
  {
    label: "Course Catalog",
    href: "/academic",
    available: true,
    active: false,
  },
  {
    label: "Attendance Sessions",
    href: "/attendance-sessions",
    available: true,
    active: false,
  },
  {
    label: "Reports",
    href: "/reports",
    available: true,
    active: false,
  },
];

const buildSteps = [
  {
    number: "01",
    title: "Academic Setup",
    description: "Programs, semesters, sections and official courses.",
    status: "complete",
    href: "/academic",
  },
  {
    number: "02",
    title: "Student Registration",
    description: "Student profiles, seat numbers and course assignments.",
    status: "complete",
    href: "/students",
  },
  {
    number: "03",
    title: "Face Enrollment",
    description: "One-time multi-sample facial registration.",
    status: "complete",
    href: "/students",
  },
  {
    number: "04",
    title: "Live Recognition",
    description: "Known-student identification and unknown-person rejection.",
    status: "complete",
    href: "/recognition",
  },
  {
    number: "05",
    title: "Liveness Verification",
    description: "Random active challenges and passive anti-spoofing.",
    status: "complete",
    href: "/liveness",
  },
  {
    number: "06",
    title: "Attendance Sessions",
    description: "Course selection, verified check-in and duplicate prevention.",
    status: "complete",
    href: "/attendance-sessions",
  },
  {
    number: "07",
    title: "Reports & Corrections",
    description: "Automatic absentees, CSV export and audited manual corrections.",
    status: "active",
    href: "/reports",
  },
];

export default function Home() {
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
            fetch(`${API_URL}/api/attendance-sessions/summary`, { cache: "no-store" }),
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

  const statusStyles = {
    checking: "bg-amber-50 text-amber-700 ring-amber-200",
    online: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    offline: "bg-red-50 text-red-700 ring-red-200",
  };

  const statusLabels = {
    checking: "Checking API",
    online: "API Online",
    offline: "API Offline",
  };

  return (
    <main className="min-h-screen bg-[#f4f7fb]">
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        <aside className="hidden w-72 shrink-0 flex-col border-r border-slate-200 bg-white px-5 py-6 lg:flex">
          <div className="flex items-center gap-3 px-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#173f5f] text-lg font-bold text-white shadow-lg shadow-slate-300">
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

          <nav className="mt-10 space-y-2">
            {navigation.map((item) => {
              if (!item.available) {
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled
                    title="This module will be added in a later step."
                    className="flex w-full cursor-not-allowed items-center justify-between rounded-xl px-4 py-3 text-left text-sm font-medium text-slate-400"
                  >
                    <span>{item.label}</span>

                    <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Soon
                    </span>
                  </button>
                );
              }

              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`block w-full rounded-xl px-4 py-3 text-left text-sm font-medium transition ${
                    item.active
                      ? "bg-[#173f5f] text-white shadow-md shadow-slate-200"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex min-h-20 items-center justify-between border-b border-slate-200 bg-white/90 px-5 backdrop-blur md:px-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                SmartFace Administration
              </p>

              <h1 className="mt-1 text-xl font-bold text-slate-900">
                Project Overview
              </h1>
            </div>

            <div
              className={`rounded-full px-4 py-2 text-xs font-semibold ring-1 ${statusStyles[apiStatus]}`}
            >
              {statusLabels[apiStatus]}
            </div>
          </header>

          <div className="p-5 md:p-8">
            <section className="overflow-hidden rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
              <div className="max-w-4xl">
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
                  AI-Based Facial Attendance
                </p>

                <h2 className="mt-4 text-3xl font-bold leading-tight md:text-5xl">
                  Reliable attendance through identity and liveness
                  verification.
                </h2>

                <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-200 md:text-base">
                  Students are registered once and recognized during
                  future course sessions using a local CPU-first
                  artificial intelligence pipeline.
                </p>

                <div className="mt-7 flex flex-wrap gap-3">
                  <span className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold ring-1 ring-white/20">
                    Live Recognition
                  </span>

                  <span className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold ring-1 ring-white/20">
                    Liveness Detection
                  </span>

                  <span className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold ring-1 ring-white/20">
                    Course-Based Attendance
                  </span>
                </div>

                <div className="mt-8 flex flex-wrap gap-3">
                  <Link
                    href="/students"
                    className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#173f5f] transition hover:bg-cyan-50"
                  >
                    Register a Student
                  </Link>

                  <Link
                    href="/academic"
                    className="inline-flex items-center justify-center rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                  >
                    Academic Setup
                  </Link>

                  <Link
                    href="/recognition"
                    className="inline-flex items-center justify-center rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                  >
                    Recognition Lab
                  </Link>

                  <Link
                    href="/liveness"
                    className="inline-flex items-center justify-center rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                  >
                    Liveness Lab
                  </Link>

                  <Link
                    href="/attendance-sessions"
                    className="inline-flex items-center justify-center rounded-xl bg-white/10 px-5 py-3 text-sm font-bold text-white ring-1 ring-white/20 transition hover:bg-white/15"
                  >
                    Start Attendance Session
                  </Link>

                  <Link
                    href="/reports"
                    className="inline-flex items-center justify-center rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-[#173f5f] transition hover:bg-cyan-200"
                  >
                    Open Reports
                  </Link>
                </div>
              </div>
            </section>

            <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatusCard
                label="Registered Students"
                value={dashboardStats.registeredStudents}
                note="Student profiles stored"
              />

              <StatusCard
                label="Pending Face Profiles"
                value={dashboardStats.pendingFaces}
                note="Waiting for facial enrollment"
              />

              <StatusCard
                label="Active Sessions"
                value={dashboardStats.activeSessions}
                note="Course attendance sessions currently open"
              />

              <StatusCard
                label="Attendance Today"
                value={dashboardStats.todayAttendance}
                note="Verified attendance records marked today"
              />
            </section>

            <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Implementation Roadmap
                </p>

                <h3 className="mt-2 text-2xl font-bold text-slate-900">
                  Current project build flow
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Every module is implemented and tested before moving
                  to the next project phase.
                </p>
              </div>

              <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {buildSteps.map((step) => (
                  <article
                    key={step.number}
                    className={`rounded-2xl border p-5 ${
                      step.status === "active"
                        ? "border-cyan-200 bg-cyan-50/60"
                        : step.status === "complete"
                          ? "border-emerald-200 bg-emerald-50/50"
                          : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#168aad]">
                        {step.number}
                      </span>

                      <StepStatus status={step.status} />
                    </div>

                    <h4 className="mt-5 font-bold text-slate-900">
                      {step.title}
                    </h4>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      {step.description}
                    </p>

                    {step.href ? (
                      <Link
                        href={step.href}
                        className="mt-5 inline-flex text-sm font-bold text-[#168aad] transition hover:text-[#173f5f]"
                      >
                        {step.status === "complete"
                          ? "Review module →"
                          : "Continue module →"}
                      </Link>
                    ) : (
                      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                        Pending
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>

            <section className="mt-7 grid gap-5 lg:grid-cols-4">
              <QuickAction
                eyebrow="Academic Configuration"
                title="Programs, semesters and sections"
                description="Review the official course catalog and manage sections for each program and semester."
                href="/academic"
                buttonLabel="Open Academic Setup"
              />

              <QuickAction
                eyebrow="Student Management"
                title="Register university students"
                description="Create student profiles, extract batch years and apply non-blocking semester guidance."
                href="/students"
                buttonLabel="Open Student Registration"
              />

              <QuickAction
                eyebrow="Biometric Verification"
                title="Test identity and liveness"
                description="Verify a registered student with random facial actions and passive photo or screen attack detection."
                href="/liveness"
                buttonLabel="Open Liveness Lab"
              />

              <QuickAction
                eyebrow="Live Class Attendance"
                title="Start a course session"
                description="Select a course and section, verify students, prevent duplicate check-ins and build the live attendance register."
                href="/attendance-sessions"
                buttonLabel="Open Attendance Sessions"
              />
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}

function StatusCard({ label, value, note }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>

      <p className="mt-3 text-2xl font-bold text-slate-900">
        {value}
      </p>

      <p className="mt-2 text-xs text-slate-400">{note}</p>
    </article>
  );
}

function StepStatus({ status }) {
  if (status === "complete") {
    return (
      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
        Complete
      </span>
    );
  }

  if (status === "active") {
    return (
      <span className="rounded-full bg-cyan-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-cyan-700">
        Active
      </span>
    );
  }

  return <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />;
}

function QuickAction({
  eyebrow,
  title,
  description,
  href,
  buttonLabel,
}) {
  return (
    <article className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
        {eyebrow}
      </p>

      <h3 className="mt-3 text-xl font-bold text-slate-900">
        {title}
      </h3>

      <p className="mt-3 text-sm leading-6 text-slate-500">
        {description}
      </p>

      <Link
        href={href}
        className="mt-6 inline-flex rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#12334d]"
      >
        {buttonLabel}
      </Link>
    </article>
  );
}