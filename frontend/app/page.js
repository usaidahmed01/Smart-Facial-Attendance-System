"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import UserMenu from "./components/UserMenu";
import { useAuth } from "./components/AuthProvider";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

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

  const statusStyles = {
    checking: "bg-amber-50 text-amber-700 ring-amber-200",
    online: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    offline: "bg-red-50 text-red-700 ring-red-200",
  };

  const statusDots = {
    checking: "bg-amber-500",
    online: "bg-emerald-500 [animation:pulse-ring_1.8s_ease-out_infinite]",
    offline: "bg-red-500",
  };

  const statusLabels = {
    checking: "Connecting…",
    online: "All systems online",
    offline: "Server offline",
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

  const firstName = (user?.full_name || "").trim().split(" ")[0];

  return (
    <main className="min-h-screen text-slate-900">
      <header className="page-header flex min-h-20 flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-8">
        <div>
          <p className="text-xs font-medium text-slate-500">
            <TodayLabel />
          </p>
          <h1 className="mt-0.5 text-2xl font-bold text-slate-900">
            <Greeting />
            {firstName ? `, ${firstName}` : ""}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`hidden items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold ring-1 sm:inline-flex ${statusStyles[apiStatus]}`}
          >
            <span className={`h-2 w-2 rounded-full ${statusDots[apiStatus]}`} />
            {statusLabels[apiStatus]}
          </div>
          <UserMenu />
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        {isViewer ? (
          <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50 px-5 py-4">
            <div>
              <p className="font-bold text-brand-600">Viewer read-only mode</p>
              <p className="mt-1 text-sm text-brand-700/80">
                You can review students, reports and analytics. All changes are made by teachers.
              </p>
            </div>
            <Link href="/reports" className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-brand-600 ring-1 ring-brand-100 transition hover:bg-brand-50">
              Open reports
            </Link>
          </section>
        ) : null}

        <section className="hero rounded-[32px]">
          <div className="grid gap-10 p-7 md:p-10 xl:grid-cols-[1.3fr_0.7fr] xl:items-center xl:p-12">
            <div>
              <p className="eyebrow eyebrow-light">Department of Computer Science · UBIT</p>

              <h2 className="mt-5 max-w-3xl text-4xl font-bold leading-[1.08] md:text-[3.4rem]">
                {isTeacher ? (
                  <>
                    Take attendance{" "}
                    <span className="text-gradient-gold">in seconds,</span>
                    <br className="hidden md:block" /> not roll calls.
                  </>
                ) : (
                  <>
                    Every attendance record,{" "}
                    <span className="text-gradient-gold">clear and verified.</span>
                  </>
                )}
              </h2>

              <p className="mt-5 max-w-xl text-[15px] leading-7 text-white/70">
                {isTeacher
                  ? "Students face the camera and turn their head. SmartFace confirms who they are, checks they're really there, and marks them present."
                  : "Browse students, finalized reports and shortage analytics. Nothing you do here changes university records."}
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                {isTeacher ? (
                  <>
                    <Link
                      href="/attendance-sessions"
                      className="btn-gold group inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold"
                    >
                      <DashIcon name="camera" className="h-4 w-4" />
                      Start attendance session
                      <span className="transition group-hover:translate-x-0.5">→</span>
                    </Link>
                    <Link
                      href="/students"
                      className="glass inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white transition hover:bg-white/15"
                    >
                      <DashIcon name="userPlus" className="h-4 w-4" />
                      Register student
                    </Link>
                  </>
                ) : (
                  <Link
                    href="/reports"
                    className="btn-gold inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold"
                  >
                    View reports →
                  </Link>
                )}

                <Link
                  href="/analytics"
                  className="glass inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white transition hover:bg-white/15"
                >
                  <DashIcon name="chart" className="h-4 w-4" />
                  Analytics
                </Link>
              </div>
            </div>

            <div className="glass rounded-[26px] p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-white/80">Today</p>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-bold text-emerald-200 ring-1 ring-emerald-300/25">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  {dashboardStats.activeSessions} live session{dashboardStats.activeSessions === 1 ? "" : "s"}
                </span>
              </div>

              <div className="mt-5 flex items-center gap-6">
                <ProgressRing value={enrollmentPercentage} />
                <div>
                  <p className="text-xs font-medium text-white/55">Face enrollment</p>
                  <p className="mt-1 font-display text-2xl font-bold">
                    <CountUp value={completedFaceProfiles} />
                    <span className="text-base text-white/45">
                      {" "}/ {dashboardStats.registeredStudents}
                    </span>
                  </p>
                  <p className="mt-1 text-xs leading-5 text-white/55">
                    students can be recognised
                  </p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-3">
                <SnapshotItem label="Marked present today" value={dashboardStats.todayAttendance} />
                <SnapshotItem label="Faces still pending" value={dashboardStats.pendingFaces} />
              </div>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatusCard
            icon="users"
            label="Registered students"
            value={dashboardStats.registeredStudents}
            note="Profiles stored"
            tone="brand"
          />
          <StatusCard
            icon="face"
            label="Face ready"
            value={completedFaceProfiles}
            note={`${dashboardStats.pendingFaces} still pending`}
            tone="emerald"
          />
          <StatusCard
            icon="camera"
            label="Live sessions"
            value={dashboardStats.activeSessions}
            note="Collecting attendance now"
            tone="gold"
          />
          <StatusCard
            icon="check"
            label="Present today"
            value={dashboardStats.todayAttendance}
            note="Verified check-ins"
            tone="violet"
          />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
          <article className="card p-6 md:p-7">
            <p className="eyebrow">Quick actions</p>
            <h3 className="mt-2 text-2xl font-bold text-slate-900">
              What would you like to do?
            </h3>

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {(isTeacher ? TEACHER_WORKFLOWS : VIEWER_WORKFLOWS).map((item, index) => (
                <WorkflowCard key={item.href} {...item} featured={index === 0} />
              ))}
            </div>
          </article>

          <article className="card p-6 md:p-7">
            <p className="eyebrow">Before class</p>
            <h3 className="mt-2 text-2xl font-bold text-slate-900">
              Readiness check
            </h3>

            <div className="mt-6 space-y-2.5">
              <ReadinessRow
                label="Server connection"
                value={apiStatus === "online" ? "Connected" : "Not connected"}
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

            <div
              className={`mt-5 rounded-2xl p-4 ring-1 ${
                dashboardStats.pendingFaces > 0
                  ? "bg-amber-50 ring-amber-200"
                  : "bg-emerald-50 ring-emerald-200"
              }`}
            >
              <p
                className={`text-sm font-bold ${
                  dashboardStats.pendingFaces > 0 ? "text-amber-800" : "text-emerald-800"
                }`}
              >
                {dashboardStats.pendingFaces > 0
                  ? `${dashboardStats.pendingFaces} face profile(s) still pending`
                  : "Every registered face is ready"}
              </p>
              <p
                className={`mt-1 text-xs leading-5 ${
                  dashboardStats.pendingFaces > 0 ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                Students without a completed face profile can&apos;t be
                recognised during class.
              </p>
            </div>

            <div className="mt-5 grid gap-2">
              <Link
                href={isTeacher ? "/students" : "/analytics"}
                className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
              >
                {isTeacher ? "Review student readiness" : "Review attendance analytics"}
              </Link>
              {isTeacher ? (
                <Link
                  href="/diagnostics"
                  className="btn-primary inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-bold"
                >
                  Check system health
                </Link>
              ) : null}
            </div>
          </article>
        </section>

        {isTeacher ? (
          <section className="card mt-6 p-6 md:p-7">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Testing tools</p>
                <h3 className="mt-2 text-2xl font-bold text-slate-900">
                  Try the camera before class
                </h3>
              </div>
              <p className="max-w-md text-sm leading-6 text-slate-500">
                Check recognition and liveness, or tune how strict
                recognition is for your classroom camera.
              </p>
            </div>

            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <ToolCard icon="scan" title="Face recognition test" description="Make sure enrolled students are recognised and strangers are rejected." href="/recognition" />
              <ToolCard icon="pulse" title="Liveness test" description="Check that a real person is in front of the camera, not a photo or screen." href="/liveness" />
              <ToolCard icon="sliders" title="Recognition tuning" description="Measure accuracy with your camera and adjust how strict matching is." href="/calibration" />
              <ToolCard icon="book" title="Courses & sections" description="Manage programmes, semesters, sections, courses and the active term." href="/academic" />
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}

const TEACHER_WORKFLOWS = [
  { icon: "camera", eyebrow: "Live classroom", title: "Start attendance", description: "Pick a course and section, then let students check in with their face.", href: "/attendance-sessions" },
  { icon: "userPlus", eyebrow: "Student setup", title: "Register and enroll faces", description: "Add students, assign courses and capture their face once.", href: "/students" },
  { icon: "report", eyebrow: "Records", title: "Review reports", description: "Finalize absentees, export CSV files and correct records with a reason.", href: "/reports" },
  { icon: "chart", eyebrow: "KU rules", title: "Check shortage risk", description: "See who is below 75%, who needs condonation and who is detained.", href: "/analytics" },
];

const VIEWER_WORKFLOWS = [
  { icon: "users", eyebrow: "Directory", title: "Review students", description: "Browse students by programme, semester, section and face status.", href: "/students" },
  { icon: "report", eyebrow: "Records", title: "Review finalized reports", description: "Inspect present, absent and corrected records and export CSV files.", href: "/reports" },
  { icon: "chart", eyebrow: "KU rules", title: "Check shortage risk", description: "See who is below 75%, who needs condonation and who is detained.", href: "/analytics" },
  { icon: "user", eyebrow: "Account", title: "Manage your account", description: "Review your access level and change your password.", href: "/account" },
];

const DASH_ICONS = {
  camera: "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zm8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  users: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm13 9v-1a4 4 0 0 0-3-3.87M16 4.13a3 3 0 0 1 0 5.75",
  userPlus: "M15 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M8.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 8v6M22 11h-6",
  user: "M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  face: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0",
  check: "M20 6 9 17l-5-5",
  report: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  book: "M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM18 20V8",
  arrow: "M5 12h14M13 6l6 6-6 6",
};

function DashIcon({ name, className = "h-5 w-5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={DASH_ICONS[name]} />
    </svg>
  );
}

function Greeting() {
  const [text, setText] = useState("Welcome");
  useEffect(() => {
    const hour = new Date().getHours();
    const value = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const timer = setTimeout(() => setText(value), 0);
    return () => clearTimeout(timer);
  }, []);
  return text;
}

function TodayLabel() {
  const [text, setText] = useState("Attendance dashboard");
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setText(
          new Date().toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
        ),
      0,
    );
    return () => clearTimeout(timer);
  }, []);
  return text;
}

function CountUp({ value, duration = 900 }) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    const start = performance.now();
    let frame;
    function tick(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else fromRef.current = value;
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return display.toLocaleString();
}

function ProgressRing({ value }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(Math.max(value, 0), 100) / 100);

  return (
    <div className="relative h-24 w-24 shrink-0">
      <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="ring-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff0c9" />
            <stop offset="1" stopColor="#e0a526" />
          </linearGradient>
        </defs>
        <circle cx="40" cy="40" r={radius} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="7" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke="url(#ring-gold)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(0.2, 0.7, 0.2, 1)" }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-display text-xl font-bold">
        <CountUp value={value} />%
      </span>
    </div>
  );
}

function SnapshotItem({ label, value }) {
  return (
    <div className="rounded-2xl bg-black/20 p-4 ring-1 ring-white/10">
      <p className="font-display text-2xl font-bold text-white">
        <CountUp value={value} />
      </p>
      <p className="mt-1 text-xs leading-5 text-white/55">{label}</p>
    </div>
  );
}

function StatusCard({ icon, label, value, note, tone }) {
  const tones = {
    brand: { tile: "bg-brand-50 text-brand-600", bar: "from-brand-600 to-[#c9434a]" },
    emerald: { tile: "bg-emerald-50 text-emerald-600", bar: "from-emerald-500 to-emerald-300" },
    gold: { tile: "bg-amber-50 text-amber-600", bar: "from-gold-500 to-gold-300" },
    violet: { tile: "bg-violet-50 text-violet-600", bar: "from-violet-500 to-fuchsia-400" },
  };
  const style = tones[tone] || tones.brand;

  return (
    <article className="card group overflow-hidden p-5 hover:-translate-y-0.5">
      <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${style.bar} opacity-80`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-500">{label}</p>
          <p className="mt-3 font-display text-4xl font-bold tracking-tight text-slate-900">
            <CountUp value={value} />
          </p>
        </div>
        <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${style.tile} transition group-hover:scale-110`}>
          <DashIcon name={icon} />
        </span>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-400">{note}</p>
    </article>
  );
}

function WorkflowCard({ icon, eyebrow, title, description, href, featured = false }) {
  return (
    <Link
      href={href}
      className={`group relative flex flex-col overflow-hidden rounded-2xl p-5 transition duration-300 hover:-translate-y-1 ${
        featured
          ? "hero !shadow-[0_18px_40px_-18px_rgb(90_15_19/0.7)]"
          : "border border-slate-200 bg-slate-50/60 hover:border-brand-100 hover:bg-white hover:shadow-md"
      }`}
    >
      <div className="flex items-center justify-between">
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-xl ${
            featured ? "bg-white/10 text-gold-400 ring-1 ring-white/15" : "bg-white text-brand-600 ring-1 ring-slate-200"
          }`}
        >
          <DashIcon name={icon} />
        </span>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-full transition group-hover:translate-x-0.5 ${
            featured ? "bg-white/10 text-white" : "bg-white text-slate-400 ring-1 ring-slate-200 group-hover:text-brand-600"
          }`}
        >
          <DashIcon name="arrow" className="h-4 w-4" />
        </span>
      </div>
      <p className={`mt-5 text-[11px] font-bold uppercase tracking-[0.14em] ${featured ? "text-gold-300" : "text-brand-500"}`}>
        {eyebrow}
      </p>
      <h4 className={`mt-1.5 font-display text-lg font-bold ${featured ? "text-white" : "text-slate-900"}`}>{title}</h4>
      <p className={`mt-1.5 text-sm leading-6 ${featured ? "text-white/70" : "text-slate-500"}`}>
        {description}
      </p>
    </Link>
  );
}

function ReadinessRow({ label, value, ready }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
      <div className="flex items-center gap-3">
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full ${
            ready ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"
          }`}
        >
          <DashIcon name={ready ? "check" : "pulse"} className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-slate-700">{label}</span>
      </div>
      <span className="text-xs font-bold text-slate-500">{value}</span>
    </div>
  );
}

function ToolCard({ icon, title, description, href }) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-slate-200 bg-white p-5 transition duration-300 hover:-translate-y-1 hover:border-brand-100 hover:shadow-md"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-white text-brand-600 ring-1 ring-brand-100">
        <DashIcon name={icon} />
      </span>
      <h4 className="mt-4 font-display text-base font-bold text-slate-900">{title}</h4>
      <p className="mt-1.5 text-sm leading-6 text-slate-500">{description}</p>
      <p className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-brand-500">
        Open
        <DashIcon name="arrow" className="h-4 w-4 transition group-hover:translate-x-1" />
      </p>
    </Link>
  );
}
