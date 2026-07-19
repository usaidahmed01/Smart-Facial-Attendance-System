"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const navigation = [
  "Overview",
  "Students",
  "Course Catalog",
  "Attendance Sessions",
  "Reports",
];

const buildSteps = [
  {
    number: "01",
    title: "Academic Setup",
    description: "Programs, semesters, sections and official courses.",
  },
  {
    number: "02",
    title: "Student Registration",
    description: "Student profiles, seat numbers and course assignments.",
  },
  {
    number: "03",
    title: "Face Enrollment",
    description: "One-time multi-sample facial registration.",
  },
  {
    number: "04",
    title: "Live Attendance",
    description: "Recognition, liveness and attendance marking.",
  },
];

export default function Home() {
  const [apiStatus, setApiStatus] = useState("checking");

  useEffect(() => {
    let isMounted = true;

    async function checkApi() {
      try {
        const response = await fetch(
          "http://127.0.0.1:8000/api/health",
          {
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error("API request failed");
        }

        const data = await response.json();

        if (isMounted) {
          setApiStatus(data.status === "online" ? "online" : "offline");
        }
      } catch {
        if (isMounted) {
          setApiStatus("offline");
        }
      }
    }

    checkApi();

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
    <main className="min-h-screen">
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
            {navigation.map((item, index) => (
              <button
                key={item}
                type="button"
                className={`w-full rounded-xl px-4 py-3 text-left text-sm font-medium transition ${
                  index === 0
                    ? "bg-[#173f5f] text-white shadow-md shadow-slate-200"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item}
              </button>
            ))}
          </nav>

          <div className="mt-auto rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-400">
              Project Mode
            </p>
            <p className="mt-2 text-sm font-semibold text-slate-800">
              CPU-first local system
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              No paid API and no mandatory GPU.
            </p>
          </div>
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
              <div className="max-w-3xl">
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
                  AI-Based Facial Attendance
                </p>

                <h2 className="mt-4 text-3xl font-bold leading-tight md:text-5xl">
                  Reliable attendance through identity and liveness
                  verification.
                </h2>

                <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-200 md:text-base">
                  Students will be registered once and recognized during
                  future course sessions using a local CPU-first artificial
                  intelligence pipeline.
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
              </div>
            </section>

            <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatusCard
                label="Registered Students"
                value="0"
                note="Student module pending"
              />

              <StatusCard
                label="Face Profiles"
                value="0"
                note="Enrollment module pending"
              />

              <StatusCard
                label="Active Session"
                value="None"
                note="No attendance running"
              />

              <StatusCard
                label="AI Engine"
                value="Pending"
                note="Added in recognition phase"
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
              </div>

              <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {buildSteps.map((step, index) => (
                  <article
                    key={step.number}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#168aad]">
                        {step.number}
                      </span>

                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          index === 0 ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                      />
                    </div>

                    <h4 className="mt-5 font-bold text-slate-900">
                      {step.title}
                    </h4>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      {step.description}
                    </p>
                  </article>
                ))}
              </div>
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
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-2 text-xs text-slate-400">{note}</p>
    </article>
  );
}