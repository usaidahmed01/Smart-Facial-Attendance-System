"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Toast from "../components/Toast";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const IDENTITY_CONFIRMATION_FRAMES = 3;
const ACTION_CONFIRMATION_FRAMES = 2;

const ACTIONS = {
  blink: {
    label: "Blink once",
    shortLabel: "Blink",
    instruction: "Keep your eyes open, blink naturally, then open them again.",
  },
  smile: {
    label: "Smile naturally",
    shortLabel: "Smile",
    instruction: "Begin with a neutral expression, then smile clearly.",
  },
  mouth_open: {
    label: "Open your mouth",
    shortLabel: "Open mouth",
    instruction: "Keep your mouth closed first, then open it naturally.",
  },
};

function createChallengeSequence() {
  const secondAction = Math.random() > 0.5 ? "smile" : "mouth_open";
  const actions = ["blink", secondAction];
  return Math.random() > 0.5 ? actions : actions.reverse();
}

async function readResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      data?.detail || "The liveness request could not be completed.",
    );
  }
  return data;
}

function createRuntime() {
  return {
    stage: "idle",
    identityKey: null,
    identityCount: 0,
    expectedStudentId: null,
    expectedStudent: null,
    challenges: [],
    challengeIndex: 0,
    actionPhase: "baseline",
    actionCount: 0,
  };
}

export default function LivenessPage() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const verificationActiveRef = useRef(false);
  const inFlightRef = useRef(false);
  const runtimeRef = useRef(createRuntime());

  const [status, setStatus] = useState({
    ready: false,
    active_model_ready: false,
    passive_models_ready: false,
    missing_files: [],
    passive_threshold: 0.65,
  });
  const [recognitionStatus, setRecognitionStatus] = useState({
    ready: false,
    registered_profiles: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [stage, setStage] = useState("idle");
  const [identityCount, setIdentityCount] = useState(0);
  const [verifiedStudent, setVerifiedStudent] = useState(null);
  const [challenges, setChallenges] = useState([]);
  const [challengeIndex, setChallengeIndex] = useState(0);
  const [actionPhase, setActionPhase] = useState("baseline");
  const [latestResult, setLatestResult] = useState(null);
  const [finalResult, setFinalResult] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => setToast(null), []);

  const applyRuntime = useCallback((runtime) => {
    runtimeRef.current = runtime;
    setStage(runtime.stage);
    setIdentityCount(runtime.identityCount);
    setVerifiedStudent(runtime.expectedStudent);
    setChallenges(runtime.challenges);
    setChallengeIndex(runtime.challengeIndex);
    setActionPhase(runtime.actionPhase);
  }, []);

  const stopCamera = useCallback(() => {
    verificationActiveRef.current = false;
    setIsVerifying(false);
    setIsAnalyzing(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setIsCameraRunning(false);
  }, []);

  useEffect(() => {
    async function loadStatus() {
      try {
        const [livenessResponse, recognitionResponse] = await Promise.all([
          fetch(`${API_URL}/api/liveness/status`, { cache: "no-store" }),
          fetch(`${API_URL}/api/face-recognition/status`, {
            cache: "no-store",
          }),
        ]);
        const [livenessData, recognitionData] = await Promise.all([
          readResponse(livenessResponse),
          readResponse(recognitionResponse),
        ]);
        setStatus(livenessData);
        setRecognitionStatus(recognitionData);
      } catch (error) {
        showToast("error", error.message, "Liveness setup unavailable");
      } finally {
        setIsLoading(false);
      }
    }

    loadStatus();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, [showToast]);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(
        "error",
        "Camera access is unavailable. Use a current Chrome or Edge browser on localhost.",
      );
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsCameraRunning(true);
      showToast("success", "Camera started successfully.");
    } catch (error) {
      const message =
        error?.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access and try again."
          : error?.name === "NotFoundError"
            ? "No webcam was found on this device."
            : "The camera could not be started. Close other camera applications and try again.";
      showToast("error", message);
    }
  }

  const completeChallenge = useCallback(
    (runtime) => {
      const nextIndex = runtime.challengeIndex + 1;
      if (nextIndex >= runtime.challenges.length) {
        const next = {
          ...runtime,
          stage: "passive",
          challengeIndex: nextIndex,
          actionPhase: "complete",
          actionCount: 0,
        };
        applyRuntime(next);
        return next;
      }

      const next = {
        ...runtime,
        challengeIndex: nextIndex,
        actionPhase: "baseline",
        actionCount: 0,
      };
      applyRuntime(next);
      return next;
    },
    [applyRuntime],
  );

  const processActiveChallenge = useCallback(
    (runtime, active) => {
      const action = runtime.challenges[runtime.challengeIndex];
      if (!action || !active?.face_found) {
        return runtime;
      }

      let next = { ...runtime };

      if (action === "blink") {
        if (runtime.actionPhase === "baseline" && active.eyes_open) {
          next.actionPhase = "action";
        } else if (
          runtime.actionPhase === "action" &&
          active.blink_detected
        ) {
          next.actionPhase = "release";
        } else if (
          runtime.actionPhase === "release" &&
          active.eyes_open
        ) {
          return completeChallenge(next);
        }
      }

      if (action === "smile") {
        if (runtime.actionPhase === "baseline" && active.smile_neutral) {
          next.actionPhase = "action";
          next.actionCount = 0;
        } else if (
          runtime.actionPhase === "action" &&
          active.smile_detected
        ) {
          next.actionCount += 1;
          if (next.actionCount >= ACTION_CONFIRMATION_FRAMES) {
            return completeChallenge(next);
          }
        } else if (runtime.actionPhase === "action") {
          next.actionCount = 0;
        }
      }

      if (action === "mouth_open") {
        if (runtime.actionPhase === "baseline" && active.mouth_closed) {
          next.actionPhase = "action";
          next.actionCount = 0;
        } else if (
          runtime.actionPhase === "action" &&
          active.mouth_open_detected
        ) {
          next.actionCount += 1;
          if (next.actionCount >= ACTION_CONFIRMATION_FRAMES) {
            return completeChallenge(next);
          }
        } else if (runtime.actionPhase === "action") {
          next.actionCount = 0;
        }
      }

      applyRuntime(next);
      return next;
    },
    [applyRuntime, completeChallenge],
  );

  const handleAnalysis = useCallback(
    (result) => {
      setLatestResult(result);
      const recognition = result.recognition;
      let runtime = runtimeRef.current;

      if (runtime.stage === "identity") {
        if (recognition.status !== "recognized" || !recognition.student) {
          const reset = {
            ...runtime,
            identityKey: null,
            identityCount: 0,
            expectedStudentId: null,
            expectedStudent: null,
          };
          applyRuntime(reset);
          return;
        }

        const studentKey = String(recognition.student.id);
        const count =
          runtime.identityKey === studentKey ? runtime.identityCount + 1 : 1;
        const next = {
          ...runtime,
          identityKey: studentKey,
          identityCount: count,
          expectedStudentId: recognition.student.id,
          expectedStudent: recognition.student,
        };

        if (count >= IDENTITY_CONFIRMATION_FRAMES) {
          next.stage = "challenge";
          next.actionPhase = "baseline";
          next.actionCount = 0;
        }
        applyRuntime(next);
        return;
      }

      if (runtime.stage === "challenge" || runtime.stage === "passive") {
        if (
          recognition.status !== "recognized" ||
          recognition.student?.id !== runtime.expectedStudentId
        ) {
          const reset = {
            ...runtime,
            stage: "identity",
            identityKey: null,
            identityCount: 0,
            expectedStudentId: null,
            expectedStudent: null,
            challengeIndex: 0,
            actionPhase: "baseline",
            actionCount: 0,
          };
          applyRuntime(reset);
          showToast(
            "warning",
            "Identity was lost or changed. Verification restarted from identity confirmation.",
          );
          return;
        }
      }

      if (runtime.stage === "challenge") {
        processActiveChallenge(runtime, result.active);
        return;
      }

      if (runtime.stage === "passive") {
        if (result.passive?.passed) {
          const verified = { ...runtime, stage: "verified" };
          applyRuntime(verified);
          setFinalResult(result);
          verificationActiveRef.current = false;
          setIsVerifying(false);
          showToast(
            "success",
            "Identity, active challenge and passive anti-spoofing all passed.",
            "Liveness verified",
          );
        } else if (result.passive?.status !== "not_run") {
          const failed = { ...runtime, stage: "failed" };
          applyRuntime(failed);
          setFinalResult(result);
          verificationActiveRef.current = false;
          setIsVerifying(false);
          showToast(
            "error",
            result.passive?.message || "Passive anti-spoofing failed.",
            "Verification rejected",
          );
        }
      }
    },
    [applyRuntime, processActiveChallenge, showToast],
  );

  const captureFrame = useCallback(async () => {
    if (
      !videoRef.current ||
      !canvasRef.current ||
      !verificationActiveRef.current ||
      inFlightRef.current
    ) {
      return;
    }

    const video = videoRef.current;
    if (!video.videoWidth || !video.videoHeight) return;

    const targetWidth = Math.min(960, video.videoWidth);
    const scale = targetWidth / video.videoWidth;
    const targetHeight = Math.round(video.videoHeight * scale);
    const canvas = canvasRef.current;
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) return;

    const formData = new FormData();
    formData.append("file", blob, "liveness-frame.jpg");
    formData.append(
      "run_passive",
      runtimeRef.current.stage === "passive" ? "true" : "false",
    );

    try {
      inFlightRef.current = true;
      setIsAnalyzing(true);
      const response = await fetch(`${API_URL}/api/liveness/analyze`, {
        method: "POST",
        body: formData,
      });
      handleAnalysis(await readResponse(response));
    } catch (error) {
      verificationActiveRef.current = false;
      setIsVerifying(false);
      showToast("error", error.message, "Verification stopped");
    } finally {
      inFlightRef.current = false;
      setIsAnalyzing(false);
    }
  }, [handleAnalysis, showToast]);

  useEffect(() => {
    if (!isVerifying) return undefined;
    let cancelled = false;
    let timeoutId;

    async function loop() {
      if (cancelled || !verificationActiveRef.current) return;
      await captureFrame();
      if (!cancelled && verificationActiveRef.current) {
        timeoutId = window.setTimeout(loop, 420);
      }
    }

    loop();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [captureFrame, isVerifying]);

  function startVerification() {
    if (!isCameraRunning) {
      showToast("error", "Start the camera first.");
      return;
    }
    if (!status.ready) {
      showToast(
        "warning",
        `Liveness models are missing: ${status.missing_files.join(", ")}`,
      );
      return;
    }
    if (!recognitionStatus.ready) {
      showToast(
        "warning",
        "Complete face enrollment for at least one student first.",
      );
      return;
    }

    const next = {
      ...createRuntime(),
      stage: "identity",
      challenges: createChallengeSequence(),
    };
    setFinalResult(null);
    setLatestResult(null);
    applyRuntime(next);
    verificationActiveRef.current = true;
    setIsVerifying(true);
  }

  function stopVerification() {
    verificationActiveRef.current = false;
    setIsVerifying(false);
    setIsAnalyzing(false);
  }

  const currentAction = challenges[challengeIndex];
  const appearance = useMemo(() => {
    const map = {
      idle: ["Ready", "border-slate-200 bg-slate-50", "bg-slate-200 text-slate-700"],
      identity: ["Confirming Identity", "border-cyan-200 bg-cyan-50", "bg-cyan-100 text-cyan-700"],
      challenge: ["Active Challenge", "border-indigo-200 bg-indigo-50", "bg-indigo-100 text-indigo-700"],
      passive: ["Passive Check", "border-amber-200 bg-amber-50", "bg-amber-100 text-amber-700"],
      verified: ["Liveness Verified", "border-emerald-200 bg-emerald-50", "bg-emerald-100 text-emerald-700"],
      failed: ["Verification Rejected", "border-red-200 bg-red-50", "bg-red-100 text-red-700"],
    };
    return map[stage] || map.idle;
  }, [stage]);

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <p className="text-sm font-semibold text-slate-500">
          Loading liveness workspace...
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-900">
      <Toast toast={toast} onClose={closeToast} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-20 max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
              SmartFace Administration
            </p>
            <h1 className="mt-1 text-xl font-bold">Liveness Verification Lab</h1>
          </div>
          <div className="flex gap-3">
            <Link
              href="/recognition"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
            >
              Recognition Lab
            </Link>
            <Link
              href="/"
              className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Overview
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
            Identity + Active + Passive Verification
          </p>
          <h2 className="mt-4 max-w-4xl text-3xl font-bold leading-tight md:text-5xl">
            Confirm that a recognized student is physically present.
          </h2>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200 md:text-base">
            SmartFace maintains the same ArcFace identity, requests two random
            facial actions and then runs MiniFASNet passive anti-spoofing on the
            final live frame.
          </p>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <SummaryCard
            label="Registered Profiles"
            value={recognitionStatus.registered_profiles}
          />
          <SummaryCard
            label="Active Liveness"
            value={status.active_model_ready ? "Ready" : "Missing"}
          />
          <SummaryCard
            label="Passive Anti-Spoofing"
            value={status.passive_models_ready ? "Ready" : "Missing"}
          />
        </section>

        {!status.ready ? (
          <section className="mt-7 rounded-[24px] border border-amber-200 bg-amber-50 p-6">
            <p className="font-bold text-amber-900">Liveness models are not ready</p>
            <p className="mt-2 text-sm leading-6 text-amber-800">
              Run <code>backend\scripts\setup_liveness_models.ps1</code> and
              restart the backend. Missing: {status.missing_files.join(", ")}.
            </p>
          </section>
        ) : null}

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
            Verification Rules
          </p>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <Rule number="01" text="Only one registered student may remain inside the camera frame." />
            <Rule number="02" text="Complete the requested actions naturally without leaving the frame." />
            <Rule number="03" text="A photo or screen must fail either the random action sequence or passive anti-spoofing." />
          </div>
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[1.4fr_0.9fr]">
          <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Camera Workspace
                </p>
                <h3 className="mt-2 text-xl font-bold">Live verification camera</h3>
              </div>
              <div className="flex gap-2">
                <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${isCameraRunning ? "bg-cyan-100 text-cyan-700" : "bg-slate-100 text-slate-600"}`}>
                  {isCameraRunning ? "Camera Active" : "Camera Off"}
                </span>
                {isAnalyzing ? (
                  <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-700">
                    Analyzing
                  </span>
                ) : null}
              </div>
            </div>

            <div className="relative aspect-video bg-slate-950">
              <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
              {!isCameraRunning ? (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                  <div>
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-2xl font-black text-white ring-1 ring-white/15">
                      SF
                    </div>
                    <p className="mt-4 font-bold text-white">Camera is not active</p>
                    <p className="mt-2 text-sm text-slate-400">
                      Start the camera before beginning liveness verification.
                    </p>
                  </div>
                </div>
              ) : null}
              {isCameraRunning ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-[72%] w-[50%] min-w-52 rounded-[42%] border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(2,6,23,0.16)]" />
                </div>
              ) : null}
            </div>
            <canvas ref={canvasRef} className="hidden" />

            <div className="flex flex-wrap gap-3 px-6 py-5">
              <button
                type="button"
                onClick={startCamera}
                className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
              >
                {isCameraRunning ? "Restart Camera" : "Start Camera"}
              </button>
              {!isVerifying ? (
                <button
                  type="button"
                  onClick={startVerification}
                  disabled={!isCameraRunning || !status.ready || !recognitionStatus.ready}
                  className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {stage === "verified" || stage === "failed"
                    ? "Run Verification Again"
                    : "Start Liveness Verification"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopVerification}
                  className="rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
                >
                  Stop Verification
                </button>
              )}
              <button
                type="button"
                onClick={stopCamera}
                disabled={!isCameraRunning}
                className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 transition hover:bg-slate-100 disabled:opacity-40"
              >
                Turn Off Camera
              </button>
            </div>
          </section>

          <aside className="space-y-5 xl:sticky xl:top-6 xl:self-start">
            <section className={`rounded-[24px] border p-6 shadow-sm ${appearance[1]}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Verification Status
                  </p>
                  <h3 className="mt-2 text-2xl font-bold">{appearance[0]}</h3>
                </div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${appearance[2]}`}>
                  {appearance[0]}
                </span>
              </div>

              {stage === "identity" ? (
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  Confirming the same registered identity across camera frames: {Math.min(identityCount, IDENTITY_CONFIRMATION_FRAMES)}/{IDENTITY_CONFIRMATION_FRAMES}.
                </p>
              ) : null}

              {stage === "challenge" && currentAction ? (
                <div className="mt-5 rounded-2xl border border-white/70 bg-white/75 p-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-indigo-500">
                    Action {challengeIndex + 1} of {challenges.length}
                  </p>
                  <p className="mt-2 text-xl font-bold text-slate-900">
                    {ACTIONS[currentAction].label}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {ACTIONS[currentAction].instruction}
                  </p>
                  <p className="mt-3 text-xs font-semibold capitalize text-slate-500">
                    Phase: {actionPhase.replace("_", " ")}
                  </p>
                </div>
              ) : null}

              {stage === "passive" ? (
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  Active actions passed. MiniFASNet is now checking the final camera frame for photo or screen presentation artifacts.
                </p>
              ) : null}

              {verifiedStudent ? (
                <div className="mt-5 rounded-2xl border border-white/70 bg-white/75 p-5">
                  <p className="text-xl font-bold text-slate-900">
                    {verifiedStudent.full_name}
                  </p>
                  <p className="mt-2 font-medium text-slate-700">
                    {verifiedStudent.seat_number}
                  </p>
                  <p className="mt-2 text-sm text-slate-500">
                    {verifiedStudent.program_code} · Semester {verifiedStudent.semester_number} · Section {verifiedStudent.section_name}
                  </p>
                </div>
              ) : null}

              {stage === "verified" && finalResult ? (
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <Metric label="Identity similarity" value={finalResult.recognition.similarity?.toFixed(4) ?? "—"} />
                  <Metric label="Passive real score" value={finalResult.passive.real_score?.toFixed(4) ?? "—"} />
                </div>
              ) : null}

              {stage === "failed" && finalResult ? (
                <p className="mt-4 text-sm font-medium leading-6 text-red-700">
                  {finalResult.passive?.message || "Liveness verification was rejected."}
                </p>
              ) : null}
            </section>

            <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                Challenge Sequence
              </p>
              <div className="mt-5 space-y-3">
                {challenges.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                    The random actions will appear when verification starts.
                  </div>
                ) : (
                  challenges.map((action, index) => {
                    const completed = index < challengeIndex || stage === "passive" || stage === "verified";
                    const active = stage === "challenge" && index === challengeIndex;
                    return (
                      <div
                        key={`${action}-${index}`}
                        className={`flex items-center justify-between rounded-2xl border px-4 py-4 ${
                          completed
                            ? "border-emerald-200 bg-emerald-50"
                            : active
                              ? "border-indigo-200 bg-indigo-50"
                              : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                            Action {index + 1}
                          </p>
                          <p className="mt-1 font-bold text-slate-900">
                            {ACTIONS[action].shortLabel}
                          </p>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-xs font-bold ${completed ? "bg-emerald-100 text-emerald-700" : active ? "bg-indigo-100 text-indigo-700" : "bg-slate-200 text-slate-600"}`}>
                          {completed ? "Passed" : active ? "Current" : "Waiting"}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {latestResult?.active?.face_found ? (
              <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Live Movement Metrics
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <Metric label="Blink" value={latestResult.active.blink_score?.toFixed(3)} />
                  <Metric label="Smile" value={latestResult.active.smile_score?.toFixed(3)} />
                  <Metric label="Mouth open" value={latestResult.active.mouth_open_score?.toFixed(3)} />
                  <Metric label="Yaw" value={`${latestResult.active.yaw_degrees?.toFixed(1)}°`} />
                </div>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}

function SummaryCard({ label, value }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
    </article>
  );
}

function Rule({ number, text }) {
  return (
    <article className="rounded-2xl bg-slate-50 p-5">
      <span className="text-xs font-black text-[#168aad]">{number}</span>
      <p className="mt-3 text-sm font-semibold leading-6 text-slate-700">
        {text}
      </p>
    </article>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-xl bg-white/80 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 font-bold text-slate-900">{value}</p>
    </div>
  );
}
