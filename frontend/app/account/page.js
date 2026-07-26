"use client";

import Link from "next/link";
import { useState } from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { useAuth } from "../components/AuthProvider";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function AccountPage() {
  const { user, logout } = useAuth();
  const [form, setForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();

    if (form.new_password !== form.confirm_password) {
      setToast({
        type: "warning",
        title: "Passwords do not match",
        message: "Confirm the same new password.",
      });
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`${API_URL}/api/auth/password`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          current_password: form.current_password,
          new_password: form.new_password,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Password could not be changed.",
        );
      }

      setForm({
        current_password: "",
        new_password: "",
        confirm_password: "",
      });
      setToast({
        type: "success",
        title: "Password updated",
        message: payload.message,
      });
    } catch (error) {
      setToast({
        type: "error",
        title: "Password update failed",
        message: error.message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-6xl items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              SmartFace Account
            </p>
            <h1 className="mt-1 text-xl font-black">My Account</h1>
          </div>
          <UserMenu />
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 p-5 md:p-8 lg:grid-cols-[0.75fr_1.25fr]">
        <section className="rounded-[26px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/50">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-cyan-300 text-xl font-black text-[#173f5f]">
            {user?.full_name
              ?.split(" ")
              .slice(0, 2)
              .map((part) => part[0])
              .join("")
              .toUpperCase()}
          </div>
          <h2 className="mt-6 text-3xl font-black">
            {user?.full_name}
          </h2>
          <p className="mt-2 text-sm text-slate-300">{user?.email}</p>
          <span className="mt-5 inline-flex rounded-full bg-white/10 px-3 py-1.5 text-xs font-black uppercase tracking-wide text-cyan-200 ring-1 ring-white/15">
            {user?.role}
          </span>

          <div className="mt-8 space-y-3 border-t border-white/10 pt-6 text-sm">
            <InfoRow
              label="Access"
              value={
                user?.role === "teacher"
                  ? "Full operational control"
                  : "Read-only reports and analytics"
              }
            />
            <InfoRow
              label="Last login"
              value={
                user?.last_login_at
                  ? new Date(user.last_login_at).toLocaleString()
                  : "First session"
              }
            />
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/"
              className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#173f5f]"
            >
              Dashboard
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white ring-1 ring-white/20"
            >
              Sign Out
            </button>
          </div>
        </section>

        <section className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
            Security
          </p>
          <h2 className="mt-2 text-2xl font-black">Change password</h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Use at least eight characters and avoid reusing your current
            password.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <PasswordField
              label="Current password"
              value={form.current_password}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  current_password: value,
                }))
              }
            />
            <PasswordField
              label="New password"
              value={form.new_password}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  new_password: value,
                }))
              }
            />
            <PasswordField
              label="Confirm new password"
              value={form.confirm_password}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  confirm_password: value,
                }))
              }
            />

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
            >
              {saving ? "Updating Password…" : "Update Password"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

function PasswordField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-slate-700">{label}</span>
      <input
        type="password"
        required
        minLength={8}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 h-12 w-full rounded-xl border border-slate-200 px-4 font-semibold outline-none focus:border-[#168aad] focus:ring-4 focus:ring-cyan-100"
      />
    </label>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-slate-400">{label}</span>
      <span className="text-right font-bold text-white">{value}</span>
    </div>
  );
}
