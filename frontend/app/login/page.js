"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import Logo from "../components/Logo";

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
            "You were signed in, but your browser blocked the sign-in cookie. Allow cookies for this site and try again.",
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
    <main className="relative min-h-screen overflow-hidden bg-[#14080a] text-slate-900">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(60rem_40rem_at_15%_20%,rgb(163_38_44/0.55),transparent_60%),radial-gradient(40rem_30rem_at_90%_85%,rgb(224_165_38/0.18),transparent_60%),radial-gradient(30rem_24rem_at_60%_0%,rgb(240_112_79/0.16),transparent_60%)]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-[0.07] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:26px_26px]"
      />

      <div className="relative mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-[1.1fr_0.9fr]">
        <section className="hidden flex-col justify-between p-12 text-white lg:flex xl:p-16">
          <div className="flex items-center gap-3">
            <span className="rounded-[14px] bg-white/5 p-[3px] ring-1 ring-white/15">
              <Logo size={40} className="block" />
            </span>
            <div>
              <p className="font-display text-xl font-bold">SmartFace</p>
              <p className="text-xs text-white/50">
                Department of Computer Science · UBIT
              </p>
            </div>
          </div>

          <div className="grid items-center gap-10 xl:grid-cols-[1fr_auto]">
            <div className="max-w-xl">
              <p className="eyebrow eyebrow-light">Face-verified attendance</p>
              <h1 className="mt-5 font-display text-5xl font-bold leading-[1.05] xl:text-6xl">
                Every face counted.{" "}
                <span className="text-gradient-gold">Every class on time.</span>
              </h1>
              <p className="mt-6 max-w-lg text-base leading-8 text-white/65">
                Students look at the camera, turn their head, and they&apos;re
                marked present. Photos and screens can&apos;t fool it, and every
                record is stored safely.
              </p>

              <div className="mt-9 flex flex-wrap gap-3 text-sm">
                <Feature icon="M5 12l4 4L19 6">Identity in under a second</Feature>
                <Feature icon="M12 3l7 4v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V7z">Anti-spoof liveness</Feature>
                <Feature icon="M4 19V9M10 19V5M16 19v-6M22 19H2">KU shortage alerts</Feature>
              </div>
            </div>

            <ScannerVisual />
          </div>

          <p className="text-xs text-white/35">
            University of Karachi · Attendance follows the 75% semester rule
          </p>
        </section>

        <section className="flex items-center justify-center p-5 md:p-10">
          <div className="w-full max-w-md animate-rise rounded-[28px] border border-white/60 bg-white/[0.97] p-7 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.55)] md:p-9">
            <div className="flex items-center gap-3 lg:hidden">
              <Logo size={44} />
              <p className="font-display text-xl font-bold">SmartFace</p>
            </div>

            <p className="eyebrow mt-6 lg:mt-0">
              {bootstrapRequired ? "First-time setup" : "Secure sign in"}
            </p>

            <h2 className="mt-3 font-display text-[2rem] font-bold leading-tight tracking-tight">
              {bootstrapRequired ? "Create the first teacher" : "Welcome back"}
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-500">
              {bootstrapRequired
                ? "This one-time account will manage SmartFace and create any additional Teacher or Viewer accounts."
                : "Sign in with your Teacher or Viewer account to continue."}
            </p>

            {error ? (
              <div className="mt-5 flex gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                <span aria-hidden="true">!</span>
                {error}
              </div>
            ) : null}

            {checking ? (
              <div className="mt-7 space-y-4" aria-label="Loading">
                <div className="shimmer h-12 rounded-xl" />
                <div className="shimmer h-12 rounded-xl" />
                <div className="shimmer h-12 rounded-xl" />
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
                    autoComplete="email"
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
                      autoComplete={bootstrapRequired ? "new-password" : "current-password"}
                      placeholder="Minimum 8 characters"
                      className="auth-input pr-20"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((current) => !current)
                      }
                      className="absolute right-2.5 top-1/2 mt-1 -translate-y-1/2 rounded-lg px-2.5 py-1.5 text-xs font-bold text-brand-500 hover:bg-brand-50"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </Field>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary group flex h-[3.25rem] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting
                    ? "Please wait…"
                    : bootstrapRequired
                      ? "Create teacher and continue"
                      : "Sign in"}
                  {!submitting ? (
                    <svg viewBox="0 0 24 24" className="h-4 w-4 transition group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  ) : null}
                </button>
              </form>
            )}

            <div className="mt-7 flex gap-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gold-400/20 text-gold-500">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 8v5M12 16.5v.5" /></svg>
              </span>
              <p className="text-xs leading-5 text-slate-600">
                Viewer accounts are read-only: they can review students,
                reports and analytics, but can&apos;t change any records.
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
          border: 1px solid #e9e1de;
          background: #faf7f6;
          padding-left: 1rem;
          padding-right: 1rem;
          font-size: 0.9rem;
          font-weight: 500;
          outline: none;
        }

        :global(.auth-input:hover) {
          border-color: #d6cbc7;
        }

        :global(.auth-input:focus) {
          background: #fff;
        }
      `}</style>
    </main>
  );
}

function ScannerVisual() {
  return (
    <div className="relative hidden h-[22rem] w-[19rem] xl:block" aria-hidden="true">
      <div className="absolute inset-6 rounded-full bg-[radial-gradient(circle,rgb(242_193_78/0.25),transparent_65%)] blur-2xl" />

      <div className="absolute left-1/2 top-1/2 flex h-64 w-64 -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden rounded-[2.5rem] border border-white/15 bg-white/[0.04] backdrop-blur">
        <Logo size={196} animated className="rounded-[2.4rem] shadow-[0_20px_50px_-10px_rgb(0_0_0/0.6)]" />
        <span className="absolute inset-x-6 top-1/2 h-0.5 rounded-full bg-gradient-to-r from-transparent via-gold-400 to-transparent shadow-[0_0_18px_rgb(242_193_78/0.9)] [animation:scan_3.2s_ease-in-out_infinite]" />
        <span className="absolute left-3 top-3 h-6 w-6 rounded-tl-xl border-l-2 border-t-2 border-gold-400" />
        <span className="absolute right-3 top-3 h-6 w-6 rounded-tr-xl border-r-2 border-t-2 border-gold-400" />
        <span className="absolute bottom-3 left-3 h-6 w-6 rounded-bl-xl border-b-2 border-l-2 border-gold-400" />
        <span className="absolute bottom-3 right-3 h-6 w-6 rounded-br-xl border-b-2 border-r-2 border-gold-400" />
      </div>

      <div className="glass absolute -left-10 top-2 rounded-2xl px-4 py-3 text-white shadow-xl [animation:float_6s_ease-in-out_infinite]">
        <p className="flex items-center gap-2 text-xs font-bold">
          <span className="h-2 w-2 rounded-full bg-emerald-400 [animation:pulse-ring_1.6s_ease-out_infinite]" />
          Identity verified
        </p>
        <p className="mt-1 text-[11px] text-white/55">98.6% match · 0.4 s</p>
      </div>

      <div className="glass absolute -right-8 top-1/2 rounded-2xl px-4 py-3 text-white shadow-xl [animation:float_7s_ease-in-out_1s_infinite]">
        <p className="text-xs font-bold">Real person</p>
        <p className="mt-1 text-[11px] text-white/55">Head turn passed</p>
      </div>

      <div className="glass absolute -left-4 bottom-0 rounded-2xl px-4 py-3 text-white shadow-xl [animation:float_8s_ease-in-out_0.5s_infinite]">
        <p className="text-[11px] text-white/55">BSCS-351 · Section A</p>
        <p className="mt-0.5 font-display text-lg font-bold">
          42<span className="text-white/40"> / 45 present</span>
        </p>
      </div>
    </div>
  );
}

function Feature({ icon, children }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-white/80">
      <svg viewBox="0 0 24 24" className="h-4 w-4 text-gold-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icon} />
      </svg>
      {children}
    </span>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-slate-700">{label}</span>
      {children}
    </label>
  );
}
