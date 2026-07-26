"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { apiFetch, getApiUrl } from "../lib/api";

const initialOverview = {
  settings: {
    institution_name: "",
    timezone_name: "Asia/Karachi",
    default_attendance_threshold: 75,
    backup_retention_count: 10,
    include_face_images_in_backup: false,
  },
  counts: {},
  storage: {},
  recognition: {},
};

export default function SystemCenterPage() {
  const [overview, setOverview] = useState(initialOverview);
  const [settingsForm, setSettingsForm] = useState(
    initialOverview.settings,
  );
  const [backups, setBackups] = useState([]);
  const [auditData, setAuditData] = useState({
    items: [],
    page: 1,
    total_pages: 1,
    total: 0,
  });
  const [auditFilters, setAuditFilters] = useState({
    search: "",
    method: "",
    result: "all",
    pageSize: "20",
  });
  const [auditPage, setAuditPage] = useState(1);
  const [activeTab, setActiveTab] = useState("overview");
  const [includeImages, setIncludeImages] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [deletingBackup, setDeletingBackup] = useState("");
  const [toast, setToast] = useState(null);

  const auditQuery = useMemo(() => {
    const params = new URLSearchParams();

    if (auditFilters.search.trim()) {
      params.set("search", auditFilters.search.trim());
    }
    if (auditFilters.method) {
      params.set("method", auditFilters.method);
    }

    params.set("result", auditFilters.result);
    params.set("page", String(auditPage));
    params.set("page_size", auditFilters.pageSize);

    return params.toString();
  }, [auditFilters, auditPage]);

  const loadOverview = useCallback(async () => {
    const response = await apiFetch("/api/system/overview", {
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        payload?.detail || "System overview could not be loaded.",
      );
    }

    setOverview(payload);
    setSettingsForm(payload.settings);
    setIncludeImages(
      payload.settings.include_face_images_in_backup,
    );
  }, []);

  const loadBackups = useCallback(async () => {
    const response = await apiFetch("/api/system/backups", {
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        payload?.detail || "Backups could not be loaded.",
      );
    }

    setBackups(payload.items || []);
  }, []);

  const loadAuditLogs = useCallback(async () => {
    const response = await apiFetch(
      `/api/system/audit-logs?${auditQuery}`,
      { cache: "no-store" },
    );
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        payload?.detail || "Audit logs could not be loaded.",
      );
    }

    setAuditData(payload);
  }, [auditQuery]);

  const loadPage = useCallback(async () => {
    setLoading(true);

    try {
      await Promise.all([
        loadOverview(),
        loadBackups(),
        loadAuditLogs(),
      ]);
    } catch (error) {
      setToast({
        type: "error",
        title: "System Center unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [loadOverview, loadBackups, loadAuditLogs]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  function updateSetting(key, value) {
    setSettingsForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  async function saveSettings(event) {
    event.preventDefault();
    setSavingSettings(true);

    try {
      const response = await apiFetch("/api/system/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          institution_name:
            settingsForm.institution_name,
          timezone_name: settingsForm.timezone_name,
          default_attendance_threshold: Number(
            settingsForm.default_attendance_threshold,
          ),
          backup_retention_count: Number(
            settingsForm.backup_retention_count,
          ),
          include_face_images_in_backup:
            settingsForm.include_face_images_in_backup,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Settings could not be saved.",
        );
      }

      setOverview((current) => ({
        ...current,
        settings: payload.settings,
      }));
      setSettingsForm(payload.settings);
      setIncludeImages(
        payload.settings.include_face_images_in_backup,
      );
      setToast({
        type: "success",
        title: "Settings saved",
        message: payload.message,
      });

      await loadAuditLogs();
    } catch (error) {
      setToast({
        type: "error",
        title: "Settings update failed",
        message: error.message,
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function createBackup() {
    setCreatingBackup(true);

    try {
      const response = await apiFetch("/api/system/backups", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          include_face_images: includeImages,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Backup could not be created.",
        );
      }

      setToast({
        type: "success",
        title: "Backup ready",
        message: payload.message,
      });

      await Promise.all([
        loadBackups(),
        loadOverview(),
        loadAuditLogs(),
      ]);
    } catch (error) {
      setToast({
        type: "error",
        title: "Backup failed",
        message: error.message,
      });
    } finally {
      setCreatingBackup(false);
    }
  }

  async function deleteBackup(filename) {
    if (
      !window.confirm(
        `Delete ${filename}? This action cannot be undone.`,
      )
    ) {
      return;
    }

    setDeletingBackup(filename);

    try {
      const response = await apiFetch(
        `/api/system/backups/${encodeURIComponent(filename)}`,
        { method: "DELETE" },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Backup could not be deleted.",
        );
      }

      setToast({
        type: "success",
        title: "Backup deleted",
        message: payload.message,
      });

      await Promise.all([
        loadBackups(),
        loadOverview(),
        loadAuditLogs(),
      ]);
    } catch (error) {
      setToast({
        type: "error",
        title: "Delete failed",
        message: error.message,
      });
    } finally {
      setDeletingBackup("");
    }
  }

  function updateAuditFilter(key, value) {
    setAuditFilters((current) => ({
      ...current,
      [key]: value,
    }));
    setAuditPage(1);
  }

  const counts = overview.counts || {};
  const storage = overview.storage || {};
  const recognition = overview.recognition || {};

  return (
    <main className="min-h-screen bg-[#f3f6fa] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="relative z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1600px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
              Teacher System Controls
            </p>
            <h1 className="mt-1 text-xl font-black">
              System Center
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/diagnostics"
              className="hidden rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-bold text-[#80161B] sm:inline-flex"
            >
              QA Diagnostics
            </Link>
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

      <div className="mx-auto max-w-[1600px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[30px] bg-[#80161B] p-7 text-white shadow-xl shadow-slate-300/50 md:p-9">
          <div className="grid gap-8 xl:grid-cols-[1.25fr_0.75fr] xl:items-end">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.22em] text-red-100">
                Operations, Safety & Accountability
              </p>
              <h2 className="mt-4 max-w-4xl text-3xl font-black leading-tight md:text-5xl">
                Keep SmartFace traceable, configurable and backed up.
              </h2>
              <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200">
                Review authenticated changes, manage local preferences
                and create portable ZIP snapshots without exposing the
                JWT secret or plain-text passwords.
              </p>
            </div>

            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
              <p className="text-xs font-black uppercase tracking-[0.15em] text-red-100">
                Recognition Status
              </p>
              <p className="mt-3 text-3xl font-black">
                {recognition.is_calibrated
                  ? "Calibrated"
                  : "Default Values"}
              </p>
              <p className="mt-2 text-sm text-slate-300">
                Threshold {numberValue(recognition.threshold, 3)} ·
                Margin {numberValue(recognition.ambiguity_margin, 3)}
              </p>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          <MetricCard
            label="Students"
            value={counts.students || 0}
          />
          <MetricCard
            label="Face Ready"
            value={counts.registered_face_profiles || 0}
          />
          <MetricCard
            label="Sessions"
            value={counts.attendance_sessions || 0}
          />
          <MetricCard
            label="Attendance Records"
            value={counts.attendance_records || 0}
          />
          <MetricCard
            label="Active Accounts"
            value={counts.active_accounts || 0}
          />
          <MetricCard
            label="Audit Events"
            value={counts.audit_events || 0}
          />
        </section>

        <section className="mt-6 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
          <TabButton
            active={activeTab === "overview"}
            onClick={() => setActiveTab("overview")}
          >
            Settings & Health
          </TabButton>
          <TabButton
            active={activeTab === "backups"}
            onClick={() => setActiveTab("backups")}
          >
            Backup Center
          </TabButton>
          <TabButton
            active={activeTab === "audit"}
            onClick={() => setActiveTab("audit")}
          >
            Audit Logs
          </TabButton>
        </section>

        {loading ? (
          <section className="mt-6 rounded-[24px] border border-slate-200 bg-white p-14 text-center text-sm font-bold text-slate-500">
            Loading System Center…
          </section>
        ) : null}

        {!loading && activeTab === "overview" ? (
          <section className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                Local Preferences
              </p>
              <h3 className="mt-2 text-2xl font-black">
                System settings
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                These settings are stored in PostgreSQL and are included
                in future backups.
              </p>

              <form
                onSubmit={saveSettings}
                className="mt-7 grid gap-5 md:grid-cols-2"
              >
                <Field label="Institution name">
                  <input
                    required
                    minLength={2}
                    value={settingsForm.institution_name}
                    onChange={(event) =>
                      updateSetting(
                        "institution_name",
                        event.target.value,
                      )
                    }
                    className="system-input"
                  />
                </Field>

                <Field label="Timezone">
                  <input
                    required
                    value={settingsForm.timezone_name}
                    onChange={(event) =>
                      updateSetting(
                        "timezone_name",
                        event.target.value,
                      )
                    }
                    placeholder="Asia/Karachi"
                    className="system-input"
                  />
                </Field>

                <Field label="Default attendance requirement">
                  <div className="relative">
                    <input
                      type="number"
                      min="1"
                      max="99"
                      required
                      value={
                        settingsForm.default_attendance_threshold
                      }
                      onChange={(event) =>
                        updateSetting(
                          "default_attendance_threshold",
                          event.target.value,
                        )
                      }
                      className="system-input pr-12"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-slate-400">
                      %
                    </span>
                  </div>
                </Field>

                <Field label="Maximum saved backups">
                  <input
                    type="number"
                    min="1"
                    max="50"
                    required
                    value={settingsForm.backup_retention_count}
                    onChange={(event) =>
                      updateSetting(
                        "backup_retention_count",
                        event.target.value,
                      )
                    }
                    className="system-input"
                  />
                </Field>

                <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:col-span-2">
                  <input
                    type="checkbox"
                    checked={
                      settingsForm.include_face_images_in_backup
                    }
                    onChange={(event) =>
                      updateSetting(
                        "include_face_images_in_backup",
                        event.target.checked,
                      )
                    }
                    className="mt-1 h-4 w-4 accent-[#80161B]"
                  />
                  <span>
                    <span className="block text-sm font-black text-slate-800">
                      Include enrollment images by default
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">
                      This makes backups significantly larger and more
                      sensitive because student facial images are included.
                    </span>
                  </span>
                </label>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="rounded-xl bg-[#80161B] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
                  >
                    {savingSettings
                      ? "Saving Settings…"
                      : "Save System Settings"}
                  </button>
                </div>
              </form>
            </article>

            <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                Storage Health
              </p>
              <h3 className="mt-2 text-2xl font-black">
                Local data footprint
              </h3>

              <div className="mt-7 space-y-4">
                <HealthRow
                  label="Face enrollment storage"
                  value={formatBytes(
                    storage.face_storage_bytes || 0,
                  )}
                  note="Accepted enrollment crops"
                />
                <HealthRow
                  label="Backup storage"
                  value={formatBytes(
                    storage.backup_storage_bytes || 0,
                  )}
                  note={`${storage.backup_count || 0} saved backup(s)`}
                />
                <HealthRow
                  label="Audit trail"
                  value={`${counts.audit_events || 0} event(s)`}
                  note="Authenticated server-side changes"
                />
                <HealthRow
                  label="Backup retention"
                  value={`${settingsForm.backup_retention_count} file(s)`}
                  note="Older files are removed automatically"
                />
              </div>

              <div className="mt-7 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-black text-amber-800">
                  Portable backup limitation
                </p>
                <p className="mt-2 text-xs leading-5 text-amber-700">
                  Password hashes and environment secrets are deliberately
                  excluded. Keep your backend <code>.env</code> separately
                  and protect every ZIP containing biometric templates.
                </p>
              </div>
            </article>
          </section>
        ) : null}

        {!loading && activeTab === "backups" ? (
          <section className="mt-6 grid gap-6 xl:grid-cols-[0.7fr_1.3fr]">
            <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                New Snapshot
              </p>
              <h3 className="mt-2 text-2xl font-black">
                Create portable backup
              </h3>
              <p className="mt-3 text-sm leading-7 text-slate-500">
                The ZIP contains JSON exports of SmartFace database
                tables plus a manifest. AI model files and environment
                secrets are never included.
              </p>

              <label className="mt-6 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <input
                  type="checkbox"
                  checked={includeImages}
                  onChange={(event) =>
                    setIncludeImages(event.target.checked)
                  }
                  className="mt-1 h-4 w-4 accent-[#80161B]"
                />
                <span>
                  <span className="block text-sm font-black">
                    Include face images
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">
                    Biometric embeddings are already in database exports.
                    Enable this only when image-level recovery is needed.
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={createBackup}
                disabled={creatingBackup}
                className="mt-6 w-full rounded-xl bg-[#80161B] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
              >
                {creatingBackup
                  ? "Creating Backup…"
                  : "Create Backup"}
              </button>
            </article>

            <article className="overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                    Saved Snapshots
                  </p>
                  <h3 className="mt-1 text-2xl font-black">
                    Backup directory
                  </h3>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-600">
                  {backups.length} file(s)
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {backups.length ? (
                  backups.map((backup) => (
                    <div
                      key={backup.filename}
                      className="flex flex-wrap items-center justify-between gap-4 px-6 py-5"
                    >
                      <div>
                        <p className="font-black text-slate-900">
                          {backup.filename}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatBytes(backup.size_bytes)} ·{" "}
                          {new Date(
                            backup.created_at,
                          ).toLocaleString()}
                        </p>
                        <span
                          className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                            backup.includes_face_images
                              ? "bg-amber-100 text-amber-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {backup.includes_face_images
                            ? "Includes face images"
                            : "Database only"}
                        </span>
                      </div>

                      <div className="flex gap-2">
                        <a
                          href={`${getApiUrl()}/api/system/backups/${encodeURIComponent(
                            backup.filename,
                          )}/download`}
                          className="rounded-xl bg-[#9B2C31] px-4 py-2.5 text-xs font-black text-white"
                        >
                          Download
                        </a>
                        <button
                          type="button"
                          disabled={
                            deletingBackup === backup.filename
                          }
                          onClick={() =>
                            deleteBackup(backup.filename)
                          }
                          className="rounded-xl border border-red-200 px-4 py-2.5 text-xs font-black text-red-600 disabled:opacity-50"
                        >
                          {deletingBackup === backup.filename
                            ? "Deleting…"
                            : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-6 py-16 text-center text-sm font-semibold text-slate-500">
                    No backups have been created yet.
                  </div>
                )}
              </div>
            </article>
          </section>
        ) : null}

        {!loading && activeTab === "audit" ? (
          <section className="mt-6 overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-6 py-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-[#9B2C31]">
                    Accountability
                  </p>
                  <h3 className="mt-1 text-2xl font-black">
                    Authenticated change history
                  </h3>
                  <p className="mt-2 text-sm text-slate-500">
                    Request bodies and passwords are never stored in this
                    log.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="search"
                    value={auditFilters.search}
                    onChange={(event) =>
                      updateAuditFilter(
                        "search",
                        event.target.value,
                      )
                    }
                    placeholder="Search user or path"
                    className="audit-control"
                  />
                  <select
                    value={auditFilters.method}
                    onChange={(event) =>
                      updateAuditFilter(
                        "method",
                        event.target.value,
                      )
                    }
                    className="audit-control"
                  >
                    <option value="">All methods</option>
                    <option value="POST">POST</option>
                    <option value="PATCH">PATCH</option>
                    <option value="PUT">PUT</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                  <select
                    value={auditFilters.result}
                    onChange={(event) =>
                      updateAuditFilter(
                        "result",
                        event.target.value,
                      )
                    }
                    className="audit-control"
                  >
                    <option value="all">All results</option>
                    <option value="success">Successful</option>
                    <option value="error">Errors</option>
                  </select>
                  <select
                    value={auditFilters.pageSize}
                    onChange={(event) =>
                      updateAuditFilter(
                        "pageSize",
                        event.target.value,
                      )
                    }
                    className="audit-control"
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
                    <th className="px-6 py-4">Time</th>
                    <th className="px-5 py-4">Actor</th>
                    <th className="px-5 py-4">Action</th>
                    <th className="px-5 py-4">Resource</th>
                    <th className="px-5 py-4">Result</th>
                    <th className="px-5 py-4">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditData.items.length ? (
                    auditData.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-6 py-4 text-xs font-semibold text-slate-500">
                          {new Date(
                            item.created_at,
                          ).toLocaleString()}
                        </td>
                        <td className="px-5 py-4">
                          <p className="text-sm font-black">
                            {item.actor_name}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {item.actor_role} · {item.ip_address || "local"}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-slate-700">
                            {item.method} · {item.action}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <p className="max-w-sm truncate text-sm font-semibold text-slate-700">
                            {item.path}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {item.resource_type || "api"}
                            {item.resource_id
                              ? ` #${item.resource_id}`
                              : ""}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <ResultBadge
                            statusCode={item.status_code}
                          />
                        </td>
                        <td className="px-5 py-4 text-sm font-bold text-slate-600">
                          {item.duration_ms} ms
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan="6"
                        className="px-6 py-16 text-center text-sm font-semibold text-slate-500"
                      >
                        No audit events match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-4">
              <p className="text-sm text-slate-500">
                Page {auditData.page || 1} of{" "}
                {auditData.total_pages || 1} ·{" "}
                {auditData.total || 0} event(s)
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={(auditData.page || 1) <= 1}
                  onClick={() =>
                    setAuditPage((current) =>
                      Math.max(current - 1, 1),
                    )
                  }
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={
                    (auditData.page || 1) >=
                    (auditData.total_pages || 1)
                  }
                  onClick={() =>
                    setAuditPage((current) => current + 1)
                  }
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </section>
        ) : null}
      </div>

      <style jsx global>{`
        .system-input {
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

        .system-input:focus,
        .audit-control:focus {
          border-color: #9B2C31;
          box-shadow: 0 0 0 4px rgba(128, 22, 27, 0.12);
        }

        .audit-control {
          min-height: 2.6rem;
          border-radius: 0.75rem;
          border: 1px solid #e2e8f0;
          background: white;
          padding: 0.6rem 0.85rem;
          font-size: 0.8rem;
          font-weight: 600;
          outline: none;
        }
      `}</style>
    </main>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-slate-700">
        {label}
      </span>
      {children}
    </label>
  );
}

function MetricCard({ label, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-black uppercase tracking-[0.12em] text-slate-400">
        {label}
      </p>
      <p className="mt-3 text-3xl font-black text-slate-900">
        {value}
      </p>
    </article>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-5 py-3 text-sm font-black transition ${
        active
          ? "bg-[#80161B] text-white"
          : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      {children}
    </button>
  );
}

function HealthRow({ label, value, note }) {
  return (
    <div className="flex items-start justify-between gap-5 rounded-2xl border border-slate-100 bg-slate-50 p-4">
      <div>
        <p className="text-sm font-black text-slate-800">
          {label}
        </p>
        <p className="mt-1 text-xs text-slate-500">{note}</p>
      </div>
      <p className="text-right text-sm font-black text-[#9B2C31]">
        {value}
      </p>
    </div>
  );
}

function ResultBadge({ statusCode }) {
  const success = statusCode < 400;

  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
        success
          ? "bg-emerald-100 text-emerald-700"
          : "bg-red-100 text-red-700"
      }`}
    >
      {statusCode}
    </span>
  );
}

function numberValue(value, digits) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toFixed(digits)
    : "—";
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;

  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  if (value < 1024 ** 3) {
    return `${(value / 1024 ** 2).toFixed(1)} MB`;
  }

  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}
