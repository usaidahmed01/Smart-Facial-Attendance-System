"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Toast from "@/app/components/Toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

async function readResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.detail || "The request could not be completed.");
  }
  return data;
}

export default function AttendanceSessionPage() {
  const params = useParams();
  const sessionId = params.id;

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const loopTimerRef = useRef(null);
  const requestRunningRef = useRef(false);

  const [pageData, setPageData] = useState({ session: null, summary: {}, records: [] });
  const [cameraActive, setCameraActive] = useState(false);
  const [verification, setVerification] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [closing, setClosing] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/attendance-sessions/${sessionId}`, { cache: "no-store" });
      const data = await readResponse(response);
      setPageData(data);
    } catch (error) {
      showToast("error", error.message);
    } finally {
      setLoading(false);
    }
  }, [sessionId, showToast]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const stopLoop = useCallback(() => {
    setScanning(false);
    if (loopTimerRef.current) {
      window.clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    stopLoop();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }, [stopLoop]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraActive(true);
      showToast("success", "Camera started successfully.");
    } catch {
      showToast("error", "Camera permission was denied or no camera is available.");
    }
  }

  const captureBlob = useCallback(() => {
    return new Promise((resolve, reject) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) {
        reject(new Error("Camera frame is not ready."));
        return;
      }
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Camera frame could not be captured."));
      }, "image/jpeg", 0.9);
    });
  }, []);

  const processFrame = useCallback(async (verificationId) => {
    if (!verificationId || requestRunningRef.current || !streamRef.current) return;
    requestRunningRef.current = true;

    try {
      const blob = await captureBlob();
      const formData = new FormData();
      formData.append("file", blob, "attendance-frame.jpg");

      const response = await fetch(
        `${API_URL}/api/attendance-sessions/${sessionId}/verification/${verificationId}/frame`,
        { method: "POST", body: formData },
      );
      const data = await readResponse(response);
      setVerification(data);

      const terminalStatuses = [
        "attendance_marked",
        "already_marked",
        "not_eligible",
        "spoof_rejected",
      ];

      if (terminalStatuses.includes(data.status)) {
        stopLoop();
        if (data.status === "attendance_marked") {
          showToast("success", data.message, "Attendance marked");
          await loadSession();
        } else if (data.status === "already_marked") {
          showToast("warning", data.message, "Already marked");
        } else {
          showToast("error", data.message, "Verification stopped");
        }
        return;
      }

      loopTimerRef.current = window.setTimeout(
        () => processFrame(verificationId),
        500,
      );
    } catch (error) {
      stopLoop();
      showToast("error", error.message);
    } finally {
      requestRunningRef.current = false;
    }
  }, [captureBlob, loadSession, sessionId, showToast, stopLoop]);

  async function startVerification() {
    if (!cameraActive) {
      showToast("warning", "Start the camera first.");
      return;
    }

    try {
      stopLoop();
      const response = await fetch(
        `${API_URL}/api/attendance-sessions/${sessionId}/verification/start`,
        { method: "POST" },
      );
      const data = await readResponse(response);
      setVerification(data);
      setScanning(true);
      loopTimerRef.current = window.setTimeout(
        () => processFrame(data.verification_id),
        300,
      );
    } catch (error) {
      showToast("error", error.message);
    }
  }

  async function closeSession() {
    if (!window.confirm("Close this attendance session? No more attendance can be marked after closing.")) return;

    try {
      setClosing(true);
      const response = await fetch(`${API_URL}/api/attendance-sessions/${sessionId}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: null }),
      });
      const data = await readResponse(response);
      stopCamera();
      showToast("success", data.message);
      await loadSession();
    } catch (error) {
      showToast("error", error.message);
    } finally {
      setClosing(false);
    }
  }

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb] text-sm font-semibold text-slate-500">Loading attendance session...</main>;
  }

  if (!pageData.session) {
    return <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]"><Link href="/attendance-sessions" className="font-bold text-[#9B2C31]">Back to Attendance Sessions</Link></main>;
  }

  const session = pageData.session;
  const challenge = verification?.current_challenge;

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1600px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9B2C31]">SmartFace Live Attendance</p>
            <h1 className="mt-1 text-xl font-bold">{session.title}</h1>
          </div>
          <div className="flex gap-3">
            <Link href="/attendance-sessions" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Sessions</Link>
            {session.status === "active" ? (
              <button type="button" onClick={closeSession} disabled={closing} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                {closing ? "Closing..." : "Close Session"}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] p-5 md:p-8">
        <section className="rounded-[28px] bg-[#80161B] p-7 text-white shadow-xl shadow-slate-300/60 md:p-9">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <span className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold ring-1 ring-white/20">{session.course.code}</span>
              <h2 className="mt-4 text-3xl font-bold md:text-4xl">{session.course.name}</h2>
              <p className="mt-3 text-sm text-slate-200">{session.program.code} · Semester {session.semester.number} · Section {session.section.name} · {session.session_date}</p>
            </div>
            <span className={`rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wide ${session.status === "active" ? "bg-emerald-400/20 text-emerald-100 ring-1 ring-emerald-300/30" : "bg-white/10 text-slate-200 ring-1 ring-white/20"}`}>
              {session.status}
            </span>
          </div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <SummaryCard label="Eligible Students" value={pageData.summary.eligible_students || 0} />
          <SummaryCard label="Present" value={pageData.summary.present_students || 0} />
          <SummaryCard label="Remaining" value={pageData.summary.remaining_students || 0} />
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[1.25fr_0.75fr]">
          <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
            <div className="relative aspect-video bg-slate-950">
              <video ref={videoRef} muted playsInline className="h-full w-full object-cover [transform:scaleX(-1)]" />
              {!cameraActive ? (
                <div className="absolute inset-0 flex items-center justify-center text-center text-slate-300">
                  <div><p className="font-bold">Camera is off</p><p className="mt-2 text-sm text-slate-400">Start the camera to begin attendance verification.</p></div>
                </div>
              ) : null}
              {scanning ? <div className="absolute left-4 top-4 rounded-full bg-cyan-400 px-3 py-1.5 text-xs font-black text-[#80161B]">SCANNING</div> : null}
            </div>
            <canvas ref={canvasRef} className="hidden" />

            <div className="flex flex-wrap gap-3 p-5">
              {!cameraActive ? (
                <button type="button" onClick={startCamera} className="rounded-xl bg-[#80161B] px-5 py-3 text-sm font-bold text-white">Start Camera</button>
              ) : (
                <button type="button" onClick={stopCamera} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700">Stop Camera</button>
              )}

              {session.status === "active" ? (
                <button type="button" onClick={startVerification} disabled={!cameraActive || scanning} className="rounded-xl bg-[#9B2C31] px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
                  {scanning ? "Verification Running..." : verification ? "Verify Next Student" : "Start Attendance Verification"}
                </button>
              ) : null}
            </div>
          </section>

          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-7">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9B2C31]">Verification Status</p>
            <h3 className="mt-2 text-2xl font-bold">{getStatusTitle(verification)}</h3>
            <p className="mt-3 text-sm leading-6 text-slate-500">{verification?.message || "Start verification when the student is ready in front of the camera."}</p>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-600">Identity confirmation</span>
                <span className="font-bold text-[#80161B]">{verification?.identity_progress?.current || 0}/{verification?.identity_progress?.required || 3}</span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-[#9B2C31] transition-all" style={{ width: `${Math.min(((verification?.identity_progress?.current || 0) / (verification?.identity_progress?.required || 3)) * 100, 100)}%` }} />
              </div>
            </div>

            {challenge ? (
              <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Current action</p>
                <p className="mt-2 text-xl font-bold text-amber-900">{challenge.label}</p>
              </div>
            ) : null}

            {verification?.challenges?.length ? (
              <div className="mt-5 space-y-3">
                {verification.challenges.map((item, index) => (
                  <div key={`${item.type}-${index}`} className={`flex items-center justify-between rounded-xl border px-4 py-3 ${item.completed ? "border-emerald-200 bg-emerald-50" : item.active ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}>
                    <span className="text-sm font-semibold">{item.label}</span>
                    <span className="text-xs font-bold uppercase text-slate-500">{item.completed ? "Done" : item.active ? "Now" : "Next"}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {verification?.student ? (
              <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Recognized student</p>
                <p className="mt-2 text-lg font-bold text-emerald-950">{verification.student.full_name}</p>
                <p className="mt-1 text-sm text-emerald-800">{verification.student.seat_number}</p>
              </div>
            ) : null}
          </section>
        </div>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9B2C31]">Attendance Register</p>
              <h3 className="mt-2 text-2xl font-bold">Present students</h3>
            </div>
            <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-600">{pageData.records.length} marked</span>
          </div>

          <div className="mt-7 overflow-x-auto">
            <table className="w-full min-w-[850px] border-collapse">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400"><th className="px-4 py-4">Student</th><th className="px-4 py-4">Seat Number</th><th className="px-4 py-4">Time</th><th className="px-4 py-4">Method</th><th className="px-4 py-4">Similarity</th><th className="px-4 py-4">Verification</th></tr></thead>
              <tbody>
                {pageData.records.map((record) => (
                  <tr key={record.id} className="border-b border-slate-100">
                    <td className="px-4 py-4 font-bold">{record.full_name}</td>
                    <td className="px-4 py-4 font-medium">{record.seat_number}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{new Date(record.marked_at).toLocaleTimeString()}</td>
                    <td className="px-4 py-4">
                      <span className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#9B2C31]">
                        {record.method === "face_head_movement"
                          ? "Face + Head Movement"
                          : "Face + Liveness"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-sm font-semibold">{record.recognition_similarity?.toFixed?.(4) ?? record.recognition_similarity}</td>
                    <td className="px-4 py-4 text-sm font-semibold">
                      {record.method === "face_head_movement"
                        ? "Passed"
                        : (record.passive_real_score?.toFixed?.(4) ?? record.passive_real_score)}
                    </td>
                  </tr>
                ))}
                {pageData.records.length === 0 ? <tr><td colSpan="6" className="px-4 py-12 text-center text-sm text-slate-500">No attendance has been marked in this session yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function getStatusTitle(verification) {
  if (!verification) return "Ready for a student";
  const titles = {
    started: "Finding identity",
    verifying_identity: "Confirming identity",
    identity_confirmed: "Identity confirmed",
    challenge_in_progress: "Move your head",
    challenge_complete: "Movement detected",
    challenges_complete: "Movement verified",
    attendance_marked: "Attendance marked",
    already_marked: "Already marked",
    not_eligible: "Student not eligible",
    spoof_rejected: "Liveness rejected",
    unknown: "Unknown person",
    no_face: "No face detected",
    multiple_faces: "Multiple faces detected",
  };
  return titles[verification.status] || "Verification in progress";
}

function SummaryCard({ label, value }) {
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-3 text-3xl font-bold text-slate-900">{value}</p></article>;
}
