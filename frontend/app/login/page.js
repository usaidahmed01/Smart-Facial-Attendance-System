"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

export default function LoginPage() {
  const [bootstrapRequired, setBootstrapRequired] = useState(false);
  const [checking, setChecking] = useState(true);
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadStatus() {
      try {
        const response = await apiFetch("/api/auth/status", {
          cache: "no-store",
        });
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(
            payload.detail || "Authentication status is unavailable.",
          );
        }

        setBootstrapRequired(payload.bootstrap_required);
      } catch (requestError) {
        setError(requestError.message);
      } finally {
        setChecking(false);
      }
    }

    loadStatus();
  }, []);

  function updateForm(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const endpoint = bootstrapRequired
        ? "/api/auth/bootstrap"
        : "/api/auth/login";

      const response = await apiFetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          bootstrapRequired
            ? form
            : {
                email: form.email,
                password: form.password,
              },
        ),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Sign in could not be completed.",
        );
      }

      const sessionResponse = await apiFetch("/api/auth/me", {
        cache: "no-store",
      });
      const sessionPayload = await sessionResponse.json().catch(() => null);

      if (!sessionResponse.ok) {
        throw new Error(
          sessionPayload?.detail ||
            "Login succeeded, but the browser did not store the session cookie. Open the frontend and backend with the same hostname.",
        );
      }

      window.location.replace("/");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#eef3f8] text-slate-900">
      <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-cyan-300/20 blur-3xl" />
      <div className="absolute -bottom-40 -right-24 h-[30rem] w-[30rem] rounded-full bg-[#173f5f]/10 blur-3xl" />

      <div className="relative mx-auto grid min-h-screen max-w-[1500px] lg:grid-cols-[1.08fr_0.92fr]">
        <section className="hidden flex-col justify-between bg-[#173f5f] p-12 text-white lg:flex xl:p-16">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-300 text-xl font-black text-[#173f5f]">
              SF
            </div>
            <div>
              <p className="text-2xl font-black">SmartFace</p>
              <p className="text-sm text-slate-300">
                AI Attendance System
              </p>
            </div>
          </div>

          <div className="max-w-xl">
            <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-200">
              Secure Classroom Access
            </p>
            <h1 className="mt-5 text-5xl font-black leading-tight">
              Attendance control for teachers. Clear insights for viewers.
            </h1>
            <p className="mt-6 text-base leading-8 text-slate-200">
              Teachers operate the complete facial-attendance workflow.
              Viewer accounts can review students, reports and analytics
              without changing university records.
            </p>

            <div className="mt-9 grid gap-3 sm:grid-cols-2">
              <RoleCard
                title="Teacher"
                description="Full operational access"
              />
              <RoleCard
                title="Viewer"
                description="Reports and analytics only"
              />
            </div>
          </div>

          <p className="text-xs text-slate-400">
            Local CPU-first facial recognition and liveness verification
          </p>
        </section>

        <section className="flex items-center justify-center p-5 md:p-10">
          <div className="w-full max-w-lg rounded-[30px] border border-white/80 bg-white/95 p-7 shadow-2xl shadow-slate-300/50 backdrop-blur md:p-9">
            <div className="lg:hidden">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#173f5f] font-black text-white">
                SF
              </div>
            </div>

            <p className="mt-6 text-xs font-black uppercase tracking-[0.18em] text-[#168aad] lg:mt-0">
              {bootstrapRequired
                ? "First-Time Setup"
                : "SmartFace Access"}
            </p>

            <h2 className="mt-3 text-3xl font-black tracking-tight">
              {bootstrapRequired
                ? "Create the first teacher"
                : "Welcome back"}
            </h2>

            <p className="mt-3 text-sm leading-6 text-slate-500">
              {bootstrapRequired
                ? "This one-time account will manage SmartFace and create any additional Teacher or Viewer accounts."
                : "Sign in with your Teacher or Viewer account to continue."}
            </p>

            {error ? (
              <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : null}

            {checking ? (
              <div className="mt-7 rounded-2xl bg-slate-50 px-5 py-8 text-center text-sm font-semibold text-slate-500">
                Checking SmartFace authentication…
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-7 space-y-5">
                {bootstrapRequired ? (
                  <Field label="Teacher full name">
                    <input
                      value={form.full_name}
                      onChange={(event) =>
                        updateForm("full_name", event.target.value)
                      }
                      required
                      minLength={2}
                      placeholder="Teacher name"
                      className="auth-input"
                    />
                  </Field>
                ) : null}

                <Field label="Email address">
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) =>
                      updateForm("email", event.target.value)
                    }
                    required
                    placeholder="teacher@university.edu"
                    className="auth-input"
                  />
                </Field>

                <Field label="Password">
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      value={form.password}
                      onChange={(event) =>
                        updateForm("password", event.target.value)
                      }
                      required
                      minLength={8}
                      placeholder="Minimum 8 characters"
                      className="auth-input pr-20"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((current) => !current)
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-bold text-[#168aad]"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </Field>

                <button
                  type="submit"
                  disabled={submitting}
                  className="h-13 w-full rounded-xl bg-[#173f5f] px-5 py-3.5 text-sm font-black text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting
                    ? "Please wait…"
                    : bootstrapRequired
                      ? "Create Teacher & Enter SmartFace"
                      : "Sign In"}
                </button>
              </form>
            )}

            <div className="mt-7 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4">
              <p className="text-xs font-bold leading-5 text-[#176b87]">
                Viewer accounts are enforced as read-only by the FastAPI
                backend, not only by hidden frontend buttons.
              </p>
            </div>
          </div>
        </section>
      </div>

      <style jsx>{`
        :global(.auth-input) {
          margin-top: 0.5rem;
          height: 3.25rem;
          width: 100%;
          border-radius: 0.875rem;
          border: 1px solid #e2e8f0;
          background: white;
          padding-left: 1rem;
          padding-right: 1rem;
          font-size: 0.9rem;
          font-weight: 600;
          outline: none;
          transition: 0.2s ease;
        }

        :global(.auth-input:focus) {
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
      <span className="text-sm font-bold text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function RoleCard({ title, description }) {
  return (
    <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
      <p className="font-black">{title}</p>
      <p className="mt-1 text-xs text-slate-300">{description}</p>
    </div>
  );
}
