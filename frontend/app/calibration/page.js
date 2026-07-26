"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Toast from "../components/Toast";
import UserMenu from "../components/UserMenu";
import { apiFetch, getApiUrl } from "../lib/api";

const initialAnalysis = {
  data_confidence: "limited",
  registered_profiles: 0,
  known_probes: 0,
  unknown_probes: 0,
  genuine: {},
  impostor: {},
  known_gap: {},
  current_settings: {
    recognition_threshold: 0.5,
    ambiguity_margin: 0.05,
    is_calibrated: false,
  },
  current_metrics: {},
  recommendation: {
    recommended_threshold: 0.5,
    recommended_margin: 0.05,
    sufficient_for_recommendation: false,
    metrics: {},
  },
  visual_scores: { genuine: [], impostor: [] },
  guidance: {},
};

export default function RecognitionCalibrationPage() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [overview, setOverview] = useState({
    settings: {},
    students: [],
    recent_samples: [],
    registered_profiles: 0,
    known_probes: 0,
    unknown_probes: 0,
  });
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [sampleType, setSampleType] = useState("known");
  const [studentId, setStudentId] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [toast, setToast] = useState(null);

  const loadCalibration = useCallback(async () => {
    setLoading(true);

    try {
      const [overviewResponse, analysisResponse] = await Promise.all([
        apiFetch("/api/recognition-calibration/overview", {
          cache: "no-store",
        }),
        apiFetch("/api/recognition-calibration/analysis", {
          cache: "no-store",
        }),
      ]);

      const [overviewPayload, analysisPayload] = await Promise.all([
        overviewResponse.json(),
        analysisResponse.json(),
      ]);

      if (!overviewResponse.ok) {
        throw new Error(
          overviewPayload.detail || "Calibration overview could not be loaded.",
        );
      }

      if (!analysisResponse.ok) {
        throw new Error(
          analysisPayload.detail || "Calibration analysis could not be loaded.",
        );
      }

      setOverview(overviewPayload);
      setAnalysis(analysisPayload);

      if (!studentId && overviewPayload.students?.length) {
        setStudentId(String(overviewPayload.students[0].id));
      }
    } catch (error) {
      setToast({
        type: "error",
        title: "Calibration unavailable",
        message: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    loadCalibration();
  }, [loadCalibration]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });

      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraActive(true);
    } catch (error) {
      setToast({
        type: "error",
        title: "Camera unavailable",
        message:
          error.message || "Allow camera access and try again.",
      });
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraActive(false);
  }

  async function captureProbe() {
    if (!cameraActive || !videoRef.current) {
      setToast({
        type: "warning",
        title: "Start the camera",
        message: "The webcam must be active before capturing a probe.",
      });
      return;
    }

    if (sampleType === "known" && !studentId) {
      setToast({
        type: "warning",
        title: "Select a student",
        message: "Known probes need the correct registered student label.",
      });
      return;
    }

    setCapturing(true);

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const context = canvas.getContext("2d");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );

      if (!blob) {
        throw new Error("The webcam frame could not be prepared.");
      }

      const formData = new FormData();
      formData.append("sample_type", sampleType);

      if (sampleType === "known") {
        formData.append("expected_student_id", studentId);
      }

      formData.append("file", blob, "calibration-probe.jpg");

      const response = await apiFetch(
        "/api/recognition-calibration/samples",
        {
          method: "POST",
          body: formData,
        },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "The calibration probe was rejected.",
        );
      }

      const score =
        sampleType === "known"
          ? payload.measurement.genuine_similarity
          : payload.measurement.best_similarity;

      setToast({
        type: "success",
        title: "Calibration probe accepted",
        message:
          sampleType === "known"
            ? `Genuine similarity: ${formatScore(score)}.`
            : `Highest registered similarity: ${formatScore(score)}.`,
      });

      await loadCalibration();
    } catch (error) {
      setToast({
        type: "error",
        title: "Probe rejected",
        message: error.message,
      });
    } finally {
      setCapturing(false);
    }
  }

  async function applyRecommendation() {
    if (!analysis.recommendation?.sufficient_for_recommendation) {
      const proceed = window.confirm(
        "The calibration dataset is still limited. Apply these provisional values anyway?",
      );

      if (!proceed) return;
    }

    setApplying(true);

    try {
      const response = await apiFetch(
        "/api/recognition-calibration/settings",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recognition_threshold:
              analysis.recommendation.recommended_threshold,
            ambiguity_margin:
              analysis.recommendation.recommended_margin,
          }),
        },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.detail || "Recognition settings could not be applied.",
        );
      }

      setToast({
        type: "success",
        title: "Recognition updated",
        message: `${payload.message} Threshold ${formatScore(
          payload.settings.recognition_threshold,
        )}, margin ${formatScore(payload.settings.ambiguity_margin)}.`,
      });
      await loadCalibration();
    } catch (error) {
      setToast({
        type: "error",
        title: "Settings update failed",
        message: error.message,
      });
    } finally {
      setApplying(false);
    }
  }

  async function clearProbes() {
    if (
      !window.confirm(
        "Delete all stored calibration embeddings? Enrolled student faces and live recognition settings will remain unchanged.",
      )
    ) {
      return;
    }

    setResetting(true);

    try {
      const response = await apiFetch(
        "/api/recognition-calibration/samples",
        { method: "DELETE" },
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(payload?.detail || "Calibration probes could not be cleared.");
      }

      setToast({
        type: "success",
        title: "Calibration reset",
        message: `${payload.deleted_samples} probe(s) removed.`,
      });
      await loadCalibration();
    } catch (error) {
      setToast({
        type: "error",
        title: "Reset failed",
        message: error.message,
      });
    } finally {
      setResetting(false);
    }
  }

  const currentThreshold = Number(
    analysis.current_settings?.recognition_threshold ?? 0.5,
  );
  const recommendedThreshold = Number(
    analysis.recommendation?.recommended_threshold ?? 0.5,
  );

  const readinessMessage = useMemo(() => {
    if (overview.registered_profiles < 2) {
      return "Enroll at least two students before meaningful impostor testing.";
    }

    if (overview.known_probes < 5) {
      return "Capture independent known probes under varied positions and lighting.";
    }

    if (overview.unknown_probes < 10) {
      return "Add unknown-person probes to measure false-accept behavior.";
    }

    return "The dataset can now provide an initial threshold recommendation.";
  }, [
    overview.registered_profiles,
    overview.known_probes,
    overview.unknown_probes,
  ]);

  return (
    <main className="min-h-screen bg-[#f3f6fa] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <canvas ref={canvasRef} className="hidden" />

      <header className="border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-20 max-w-[1600px] flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-8">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              Recognition Quality Lab
            </p>
            <h1 className="mt-1 text-xl font-black">
              Calibration & Accuracy Testing
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/recognition"
              className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 sm:inline-flex"
            >
              Recognition Lab
            </Link>
            <Link
              href="/"
              className="hidden rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-bold text-white sm:inline-flex"
            >
              Dashboard
            </Link>
            <UserMenu compact />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] p-5 md:p-8">
        <section className="relative overflow-hidden rounded-[30px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-9">
          <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-cyan-300/10 blur-3xl" />
          <div className="relative grid gap-8 xl:grid-cols-[1.2fr_0.8fr] xl:items-end">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-200">
                Independent Probe Evaluation
              </p>
              <h2 className="mt-4 max-w-4xl text-3xl font-black leading-tight md:text-5xl">
                Replace guessed recognition values with evidence from your own camera and students.
              </h2>
              <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200">
                Capture new known-person and unknown-person probes. SmartFace measures genuine and impostor similarities, estimates false accepts and false rejects, and recommends a safer decision threshold.
              </p>
            </div>

            <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.14em] text-cyan-200">
                    Data Confidence
                  </p>
                  <p className="mt-2 text-2xl font-black capitalize">
                    {analysis.data_confidence}
                  </p>
                </div>
                <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-black ring-1 ring-white/15">
                  {analysis.registered_profiles} profile(s)
                </span>
              </div>
              <p className="mt-4 text-xs leading-6 text-slate-300">
                {readinessMessage}
              </p>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            label="Registered Profiles"
            value={overview.registered_profiles || 0}
            note="Available student templates"
          />
          <MetricCard
            label="Known Probes"
            value={overview.known_probes || 0}
            note="Independent enrolled-person captures"
          />
          <MetricCard
            label="Unknown Probes"
            value={overview.unknown_probes || 0}
            note="People not enrolled in SmartFace"
          />
          <MetricCard
            label="Live Threshold"
            value={formatScore(currentThreshold)}
            note={
              analysis.current_settings?.is_calibrated
                ? "Calibrated database setting"
                : "Initial prototype setting"
            }
          />
          <MetricCard
            label="Recommended"
            value={formatScore(recommendedThreshold)}
            note={`Margin ${formatScore(
              analysis.recommendation?.recommended_margin,
            )}`}
            tone="highlight"
          />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
          <article className="overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
                  Calibration Capture
                </p>
                <h3 className="mt-1 text-2xl font-black">Collect a labeled probe</h3>
              </div>
              <span className={`rounded-full px-3 py-1.5 text-xs font-black ${
                cameraActive
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-500"
              }`}>
                {cameraActive ? "Camera Active" : "Camera Stopped"}
              </span>
            </div>

            <div className="p-5 md:p-6">
              <div className="relative aspect-video overflow-hidden rounded-[24px] bg-[#0d2334]">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className={`h-full w-full scale-x-[-1] object-cover ${
                    cameraActive ? "opacity-100" : "opacity-0"
                  }`}
                />

                {!cameraActive ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center text-white">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-xl font-black ring-1 ring-white/15">
                      CAM
                    </div>
                    <p className="mt-5 text-lg font-black">Camera preview is off</p>
                    <p className="mt-2 max-w-md text-sm leading-6 text-slate-300">
                      Use the same webcam and approximate classroom lighting used during attendance.
                    </p>
                  </div>
                ) : null}

                {capturing ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#0d2334]/70 text-sm font-black text-white backdrop-blur-sm">
                    Detecting face and measuring similarity…
                  </div>
                ) : null}
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <Field label="Probe type">
                  <select
                    value={sampleType}
                    onChange={(event) => setSampleType(event.target.value)}
                    className="calibration-input"
                  >
                    <option value="known">Known — enrolled student</option>
                    <option value="unknown">Unknown — not enrolled</option>
                  </select>
                </Field>

                <Field label="Expected student">
                  <select
                    value={studentId}
                    disabled={sampleType === "unknown"}
                    onChange={(event) => setStudentId(event.target.value)}
                    className="calibration-input disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    <option value="">Select registered student</option>
                    {overview.students?.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.seat_number} — {student.full_name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-black text-white"
                  >
                    Start Camera
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={captureProbe}
                      disabled={capturing}
                      className="rounded-xl bg-[#168aad] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
                    >
                      {capturing ? "Analyzing Probe…" : "Capture Calibration Probe"}
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700"
                    >
                      Stop Camera
                    </button>
                  </>
                )}
              </div>

              <div className="mt-5 rounded-2xl border border-cyan-100 bg-cyan-50/70 p-4 text-sm leading-6 text-cyan-900">
                {sampleType === "known" ? (
                  <>
                    Confirm the person in front of the camera is exactly the selected enrolled student. Capture varied neutral, slight-left, slight-right and normal-lighting probes on a later session than enrollment when possible.
                  </>
                ) : (
                  <>
                    The person must not have a registered SmartFace profile. Unknown probes measure whether an unenrolled person could cross the recognition threshold.
                  </>
                )}
              </div>
            </div>
          </article>

          <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              Recommended Decision Values
            </p>
            <h3 className="mt-2 text-2xl font-black">Calibration result</h3>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <ResultBox
                label="Threshold"
                value={formatScore(recommendedThreshold)}
              />
              <ResultBox
                label="Ambiguity Margin"
                value={formatScore(
                  analysis.recommendation?.recommended_margin,
                )}
              />
              <ResultBox
                label="True Accept Rate"
                value={formatPercent(
                  analysis.recommendation?.metrics?.tar,
                )}
              />
              <ResultBox
                label="False Accept Rate"
                value={formatPercent(
                  analysis.recommendation?.metrics?.far,
                )}
                danger={
                  Number(analysis.recommendation?.metrics?.far || 0) > 0.01
                }
              />
            </div>

            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <ComparisonRow
                label="Current false rejects"
                current={analysis.current_metrics?.false_reject ?? 0}
                recommended={
                  analysis.recommendation?.metrics?.false_reject ?? 0
                }
              />
              <ComparisonRow
                label="Current false accepts"
                current={analysis.current_metrics?.false_accept ?? 0}
                recommended={
                  analysis.recommendation?.metrics?.false_accept ?? 0
                }
              />
              <ComparisonRow
                label="Balanced accuracy"
                current={formatPercent(
                  analysis.current_metrics?.balanced_accuracy,
                )}
                recommended={formatPercent(
                  analysis.recommendation?.metrics?.balanced_accuracy,
                )}
              />
            </div>

            {!analysis.recommendation?.sufficient_for_recommendation ? (
              <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="font-black text-amber-800">Provisional recommendation</p>
                <p className="mt-2 text-xs leading-6 text-amber-700">
                  Add more known and unknown probes before treating this value as final. A small dataset can make FAR or FRR appear unrealistically perfect.
                </p>
              </div>
            ) : null}

            <button
              type="button"
              onClick={applyRecommendation}
              disabled={applying || loading}
              className="mt-5 w-full rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-black text-white disabled:opacity-60"
            >
              {applying ? "Applying Settings…" : "Apply Recommended Settings"}
            </button>

            <p className="mt-3 text-center text-xs leading-5 text-slate-400">
              Applied values are used immediately by Recognition, Liveness and Attendance Sessions.
            </p>
          </article>
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
          <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
                  Score Separation
                </p>
                <h3 className="mt-2 text-2xl font-black">Genuine vs impostor similarities</h3>
              </div>
              <div className="flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-wide">
                <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-emerald-700">Known genuine</span>
                <span className="rounded-full bg-red-100 px-3 py-1.5 text-red-700">Impostor</span>
              </div>
            </div>

            <ScorePlot
              genuine={analysis.visual_scores?.genuine || []}
              impostor={analysis.visual_scores?.impostor || []}
              currentThreshold={currentThreshold}
              recommendedThreshold={recommendedThreshold}
            />

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <ScoreSummary label="Genuine Mean" value={analysis.genuine?.mean} />
              <ScoreSummary label="Lowest Genuine" value={analysis.genuine?.minimum} />
              <ScoreSummary label="Impostor Mean" value={analysis.impostor?.mean} />
              <ScoreSummary label="Highest Impostor" value={analysis.impostor?.maximum} />
            </div>
          </article>

          <article className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
              Calibration Discipline
            </p>
            <h3 className="mt-2 text-2xl font-black">How to collect useful probes</h3>

            <div className="mt-6 space-y-4">
              <Guidance number="01" text="Use independent captures, not the original enrollment photographs." />
              <Guidance number="02" text="Capture each enrolled student 5–10 times across realistic classroom conditions." />
              <Guidance number="03" text="Capture 15–20 unknown probes from people who have no face profile." />
              <Guidance number="04" text="Include glasses, small pose changes and normal lighting variation." />
              <Guidance number="05" text="Recalibrate after changing camera, model pack or enrollment process." />
            </div>

            <div className="mt-6 flex flex-col gap-2">
              <a
                href={`${getApiUrl()}/api/recognition-calibration/export.csv`}
                className="rounded-xl border border-slate-200 px-4 py-3 text-center text-sm font-black text-slate-700"
              >
                Export Calibration CSV
              </a>
              <button
                type="button"
                onClick={clearProbes}
                disabled={resetting}
                className="rounded-xl border border-red-200 px-4 py-3 text-sm font-black text-red-600 disabled:opacity-60"
              >
                {resetting ? "Clearing Probes…" : "Clear Calibration Probes"}
              </button>
            </div>
          </article>
        </section>

        <section className="mt-6 overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#168aad]">
                Recent Probes
              </p>
              <h3 className="mt-1 text-2xl font-black">Calibration capture log</h3>
            </div>
            <span className="text-sm font-bold text-slate-500">
              Embeddings only — images not retained
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-4">Probe</th>
                  <th className="px-5 py-4">Expected Identity</th>
                  <th className="px-5 py-4">Detection</th>
                  <th className="px-5 py-4">Sharpness</th>
                  <th className="px-5 py-4">Brightness</th>
                  <th className="px-5 py-4">Captured</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-sm text-slate-500">
                      Loading calibration probes…
                    </td>
                  </tr>
                ) : overview.recent_samples?.length ? (
                  overview.recent_samples.map((sample) => (
                    <tr key={sample.id}>
                      <td className="px-6 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${
                          sample.sample_type === "known"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-red-100 text-red-700"
                        }`}>
                          {sample.sample_type}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-black text-slate-900">
                          {sample.expected_student?.full_name || "Unknown person"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {sample.expected_student?.seat_number || "Not enrolled"}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-sm font-bold text-slate-700">
                        {formatScore(sample.detection_score)}
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {sample.blur_score}
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {sample.brightness}
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-500">
                        {new Date(sample.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-sm text-slate-500">
                      No independent calibration probes have been captured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <style jsx global>{`
        .calibration-input {
          margin-top: 0.5rem;
          height: 3rem;
          width: 100%;
          border-radius: 0.75rem;
          border: 1px solid rgb(226 232 240);
          background: white;
          padding: 0 1rem;
          font-size: 0.875rem;
          font-weight: 600;
          color: rgb(30 41 59);
          outline: none;
        }

        .calibration-input:focus {
          border-color: #168aad;
          box-shadow: 0 0 0 4px rgb(22 138 173 / 0.12);
        }
      `}</style>
    </main>
  );
}

function MetricCard({ label, value, note, tone = "default" }) {
  return (
    <article className={`rounded-2xl border p-5 shadow-sm ${
      tone === "highlight"
        ? "border-cyan-200 bg-cyan-50/70"
        : "border-slate-200 bg-white"
    }`}>
      <p className="text-sm font-semibold text-slate-500">{label}</p>
      <p className="mt-3 text-3xl font-black tracking-tight">{value}</p>
      <p className="mt-2 text-xs leading-5 text-slate-400">{note}</p>
    </article>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-xs font-black uppercase tracking-[0.12em] text-slate-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function ResultBox({ label, value, danger = false }) {
  return (
    <div className={`rounded-2xl border p-4 ${
      danger
        ? "border-red-200 bg-red-50"
        : "border-slate-200 bg-slate-50"
    }`}>
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className={`mt-2 text-2xl font-black ${
        danger ? "text-red-700" : "text-slate-900"
      }`}>
        {value}
      </p>
    </div>
  );
}

function ComparisonRow({ label, current, recommended }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200 py-3 last:border-0">
      <span className="text-sm font-semibold text-slate-600">{label}</span>
      <div className="flex items-center gap-2 text-xs font-black">
        <span className="rounded-lg bg-white px-2.5 py-1.5 text-slate-500 ring-1 ring-slate-200">
          {current}
        </span>
        <span className="text-slate-300">→</span>
        <span className="rounded-lg bg-cyan-100 px-2.5 py-1.5 text-[#176b87]">
          {recommended}
        </span>
      </div>
    </div>
  );
}

function ScorePlot({ genuine, impostor, currentThreshold, recommendedThreshold }) {
  const width = 1000;
  const height = 260;
  const left = 45;
  const right = 20;
  const plotWidth = width - left - right;
  const toX = (score) => left + Math.max(0, Math.min(1, Number(score))) * plotWidth;

  const sampledGenuine = genuine.slice(0, 150);
  const sampledImpostor = impostor.slice(0, 220);

  return (
    <div className="mt-7 overflow-x-auto rounded-2xl border border-slate-200 bg-slate-50 p-3">
      {genuine.length || impostor.length ? (
        <svg viewBox={`0 0 ${width} ${height}`} className="min-w-[720px]">
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
            <g key={tick}>
              <line
                x1={toX(tick)}
                x2={toX(tick)}
                y1="25"
                y2="220"
                stroke="#dbe4ee"
                strokeWidth="1"
              />
              <text
                x={toX(tick)}
                y="245"
                textAnchor="middle"
                fontSize="13"
                fill="#64748b"
                fontWeight="700"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          ))}

          <text x="8" y="82" fontSize="13" fill="#047857" fontWeight="800">
            Genuine
          </text>
          <text x="8" y="177" fontSize="13" fill="#b91c1c" fontWeight="800">
            Impostor
          </text>

          {sampledGenuine.map((score, index) => (
            <circle
              key={`g-${index}`}
              cx={toX(score)}
              cy={55 + (index % 5) * 9}
              r="4"
              fill="#10b981"
              fillOpacity="0.72"
            />
          ))}

          {sampledImpostor.map((score, index) => (
            <circle
              key={`i-${index}`}
              cx={toX(score)}
              cy={145 + (index % 6) * 9}
              r="3.5"
              fill="#ef4444"
              fillOpacity="0.58"
            />
          ))}

          <line
            x1={toX(currentThreshold)}
            x2={toX(currentThreshold)}
            y1="22"
            y2="220"
            stroke="#64748b"
            strokeWidth="3"
            strokeDasharray="7 6"
          />
          <text
            x={toX(currentThreshold) - 6}
            y="18"
            textAnchor="end"
            fontSize="12"
            fill="#475569"
            fontWeight="800"
          >
            Current {formatScore(currentThreshold)}
          </text>

          <line
            x1={toX(recommendedThreshold)}
            x2={toX(recommendedThreshold)}
            y1="22"
            y2="220"
            stroke="#168aad"
            strokeWidth="4"
          />
          <text
            x={toX(recommendedThreshold) + 6}
            y="18"
            textAnchor="start"
            fontSize="12"
            fill="#168aad"
            fontWeight="900"
          >
            Recommended {formatScore(recommendedThreshold)}
          </text>
        </svg>
      ) : (
        <div className="flex h-56 items-center justify-center text-center text-sm leading-6 text-slate-500">
          Capture known and unknown probes to visualize score separation.
        </div>
      )}
    </div>
  );
}

function ScoreSummary({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="mt-2 text-lg font-black">{formatScore(value)}</p>
    </div>
  );
}

function Guidance({ number, text }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-100 text-xs font-black text-[#168aad]">
        {number}
      </span>
      <p className="pt-1 text-sm leading-6 text-slate-600">{text}</p>
    </div>
  );
}

function formatScore(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }

  return Number(value).toFixed(3);
}

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }

  return `${(Number(value) * 100).toFixed(1)}%`;
}
