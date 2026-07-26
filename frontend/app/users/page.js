"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { useAuth } from "../components/AuthProvider";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const initialForm = {
  full_name: "",
  email: "",
  password: "",
  role: "viewer",
};

export default function UsersPage() {
  const { user } = useAuth();
  const [data, setData] = useState({
    total: 0,
    teachers: 0,
    viewers: 0,
    items: [],
  });
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [changingId, setChangingId] = useState(null);
  const [toast, setToast] = useState(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/auth/users`, {
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Accounts could not be loaded.",
        );
      }

      setData(payload);
    } catch (error) {
      setToast({
        type: "error",
        title: "Accounts unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function createAccount(event) {
    event.preventDefault();
    setCreating(true);

    try {
      const response = await fetch(`${API_URL}/api/auth/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Account could not be created.",
        );
      }

      setForm(initialForm);
      setToast({
        type: "success",
        title: "Account created",
        message: payload.message,
      });
      await loadUsers();
    } catch (error) {
      setToast({
        type: "error",
        title: "Account creation failed",
        message: error.message,
      });
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(account) {
    const nextActive = !account.is_active;
    const action = nextActive ? "activate" : "deactivate";

    if (
      !window.confirm(
        `Do you want to ${action} ${account.full_name}'s account?`,
      )
    ) {
      return;
    }

    setChangingId(account.id);

    try {
      const response = await fetch(
        `${API_URL}/api/auth/users/${account.id}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            is_active: nextActive,
          }),
        },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Account status could not be changed.",
        );
      }

      setToast({
        type: "success",
        title: "Account updated",
        message: payload.message,
      });
      await loadUsers();
    } catch (error) {
      setToast({
        type: "error",
        title: "Status update failed",
        message: error.message,
      });
    } finally {
      setChangingId(null);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              Teacher Access
            </p>
            <h1 className="mt-1 text-xl font-black">
              Teacher & Viewer Accounts
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 sm:inline-flex"
            >
              Dashboard
            </Link>
            <UserMenu />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/50 md:p-9">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-200">
            Simple Two-Role Access
          </p>
          <h2 className="mt-4 max-w-4xl text-3xl font-black md:text-5xl">
            Teachers operate SmartFace. Viewers safely review the results.
          </h2>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200">
            Viewer access is read-only at the API level. Creating,
            editing, deleting, face enrollment, live attendance and
            corrections remain Teacher-only.
          </p>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-3">
          <SummaryCard label="All Accounts" value={data.total} />
          <SummaryCard label="Teachers" value={data.teachers} />
          <SummaryCard label="Viewers" value={data.viewers} />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[0.75fr_1.25fr]">
          <article className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              New Account
            </p>
            <h3 className="mt-2 text-2xl font-black">
              Create Teacher or Viewer
            </h3>

            <form onSubmit={createAccount} className="mt-6 space-y-5">
              <Field label="Full name">
                <input
                  required
                  minLength={2}
                  value={form.full_name}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      full_name: event.target.value,
                    }))
                  }
                  className="account-input"
                />
              </Field>

              <Field label="Email">
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                  className="account-input"
                />
              </Field>

              <Field label="Temporary password">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      password: event.target.value,
                    }))
                  }
                  className="account-input"
                />
              </Field>

              <Field label="Role">
                <select
                  value={form.role}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      role: event.target.value,
                    }))
                  }
                  className="account-input"
                >
                  <option value="viewer">
                    Viewer — read-only
                  </option>
                  <option value="teacher">
                    Teacher — full access
                  </option>
                </select>
              </Field>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
              >
                {creating ? "Creating Account…" : "Create Account"}
              </button>
            </form>
          </article>

          <article className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-6 py-5">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
                Existing Accounts
              </p>
              <h3 className="mt-1 text-2xl font-black">
                Access directory
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                    <th className="px-6 py-4">Account</th>
                    <th className="px-5 py-4">Role</th>
                    <th className="px-5 py-4">Status</th>
                    <th className="px-5 py-4">Last Login</th>
                    <th className="px-5 py-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td
                        colSpan="5"
                        className="px-6 py-14 text-center text-sm text-slate-500"
                      >
                        Loading accounts…
                      </td>
                    </tr>
                  ) : data.items.length ? (
                    data.items.map((account) => (
                      <tr key={account.id}>
                        <td className="px-6 py-4">
                          <p className="font-black">{account.full_name}</p>
                          <p className="mt-1 text-sm text-slate-500">
                            {account.email}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <RoleBadge role={account.role} />
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                              account.is_active
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-red-100 text-red-700"
                            }`}
                          >
                            {account.is_active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-500">
                          {account.last_login_at
                            ? new Date(
                                account.last_login_at,
                              ).toLocaleString()
                            : "Never"}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            disabled={
                              changingId === account.id ||
                              account.id === user?.id
                            }
                            onClick={() => toggleStatus(account)}
                            className={`rounded-xl px-3 py-2 text-xs font-black disabled:cursor-not-allowed disabled:opacity-40 ${
                              account.is_active
                                ? "border border-red-200 text-red-600 hover:bg-red-50"
                                : "bg-emerald-600 text-white hover:bg-emerald-700"
                            }`}
                          >
                            {changingId === account.id
                              ? "Updating…"
                              : account.id === user?.id
                                ? "Current Account"
                                : account.is_active
                                  ? "Deactivate"
                                  : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan="5"
                        className="px-6 py-14 text-center text-sm text-slate-500"
                      >
                        No accounts found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      </div>

      <style jsx>{`
        :global(.account-input) {
          margin-top: 0.5rem;
          height: 3rem;
          width: 100%;
          border-radius: 0.75rem;
          border: 1px solid #e2e8f0;
          padding: 0 1rem;
          font-size: 0.875rem;
          font-weight: 600;
          outline: none;
        }

        :global(.account-input:focus) {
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

function SummaryCard({ label, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-semibold text-slate-500">{label}</p>
      <p className="mt-3 text-3xl font-black">{value}</p>
    </article>
  );
}

function RoleBadge({ role }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
        role === "teacher"
          ? "bg-[#173f5f] text-white"
          : "bg-cyan-100 text-[#176b87]"
      }`}
    >
      {role}
    </span>
  );
}
