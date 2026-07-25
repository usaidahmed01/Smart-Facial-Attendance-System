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

const EMPTY_RESULT = {
  status: "idle",
  message: "Start the camera, then begin recognition.",
  student: null,
  similarity: null,
  recognition_threshold: 0.5,
  processing_ms: null,
};

async function readResponse(response) {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.detail || "The recognition request could not be completed.",
    );
  }

  return data;
}

export default function RecognitionPage() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const recognitionActiveRef = useRef(false);
  const inFlightRef = useRef(false);
  const confirmationRef = useRef({ key: null, count: 0 });

  const [engineStatus, setEngineStatus] = useState({
    ready: false,
    registered_profiles: 0,
    recognition_threshold: 0.5,
    ambiguity_margin: 0.05,
    confirmation_frames: 3,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [latestResult, setLatestResult] = useState(EMPTY_RESULT);
  const [stableResult, setStableResult] = useState(EMPTY_RESULT);
  const [confirmationCount, setConfirmationCount] = useState(0);
  const [recentMatches, setRecentMatches] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => {
    setToast(null);
  }, []);

  const stopCamera = useCallback(() => {
    recognitionActiveRef.current = false;
    setIsRecognizing(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setIsCameraRunning(false);
    setIsAnalyzing(false);
  }, []);

  useEffect(() => {
    async function loadStatus() {
      try {
        const response = await fetch(
          `${API_URL}/api/face-recognition/status`,
          { cache: "no-store" },
        );

        const data = await readResponse(response);
        setEngineStatus(data);
      } catch (requestError) {
        showToast("error", requestError.message);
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
        "This browser does not provide camera access. Open the app on localhost in a current Chrome or Edge browser.",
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
      setLatestResult(EMPTY_RESULT);
      setStableResult(EMPTY_RESULT);
      showToast("success", "Camera started successfully.");
    } catch (cameraError) {
      const message =
        cameraError?.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access from the browser address bar and try again."
          : cameraError?.name === "NotFoundError"
            ? "No webcam was found on this device."
            : "The camera could not be started. Close other camera applications and try again.";

      showToast("error", message);
    }
  }

  const captureFrame = useCallback(async () => {
    if (
      !videoRef.current ||
      !canvasRef.current ||
      !recognitionActiveRef.current ||
      inFlightRef.current
    ) {
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;

    if (!sourceWidth || !sourceHeight) {
      return;
    }

    const targetWidth = Math.min(960, sourceWidth);
    const scale = targetWidth / sourceWidth;
    const targetHeight = Math.round(sourceHeight * scale);

    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const context = canvas.getContext("2d");

    if (!context) {
      return;
    }

    context.drawImage(video, 0, 0, targetWidth, targetHeight);

    const imageBlob = await new Promise((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.88);
    });

    if (!imageBlob) {
      return;
    }

    const formData = new FormData();
    formData.append("file", imageBlob, "live-recognition-frame.jpg");

    try {
      inFlightRef.current = true;
      setIsAnalyzing(true);

      const response = await fetch(
        `${API_URL}/api/face-recognition/identify`,
        {
          method: "POST",
          body: formData,
        },
      );

      const result = await readResponse(response);
      setLatestResult(result);

      const resultKey =
        result.status === "recognized" && result.student
          ? `recognized:${result.student.id}`
          : result.status;

      if (confirmationRef.current.key === resultKey) {
        confirmationRef.current.count += 1;
      } else {
        confirmationRef.current = {
          key: resultKey,
          count: 1,
        };
      }

      const currentCount = confirmationRef.current.count;
      setConfirmationCount(currentCount);

      if (result.status === "recognized") {
        if (currentCount >= engineStatus.confirmation_frames) {
          const verifiedResult = {
            ...result,
            status: "verified",
            message: "Identity verified across consecutive camera frames.",
          };

          setStableResult(verifiedResult);

          setRecentMatches((current) => {
            const latest = current[0];

            if (
              latest?.student?.id === result.student.id &&
              Date.now() - latest.timestamp < 4000
            ) {
              return current;
            }

            return [
              {
                student: result.student,
                similarity: result.similarity,
                timestamp: Date.now(),
              },
              ...current,
            ].slice(0, 5);
          });
        } else {
          setStableResult({
            ...result,
            status: "verifying",
            message: `Confirming identity ${currentCount}/${engineStatus.confirmation_frames}...`,
          });
        }
      } else {
        setStableResult(result);
      }
    } catch (requestError) {
      recognitionActiveRef.current = false;
      setIsRecognizing(false);
      showToast("error", requestError.message, "Recognition stopped");
    } finally {
      inFlightRef.current = false;
      setIsAnalyzing(false);
    }
  }, [engineStatus.confirmation_frames, showToast]);

  useEffect(() => {
    if (!isRecognizing) {
      return undefined;
    }

    let cancelled = false;
    let timeoutId;

    async function loop() {
      if (cancelled || !recognitionActiveRef.current) {
        return;
      }

      await captureFrame();

      if (!cancelled && recognitionActiveRef.current) {
        timeoutId = window.setTimeout(loop, 350);
      }
    }

    loop();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [captureFrame, isRecognizing]);

  function startRecognition() {
    if (!isCameraRunning) {
      showToast("error", "Start the camera before beginning recognition.");
      return;
    }

    if (!engineStatus.ready) {
      showToast(
        "warning",
        "No registered face profiles are available. Complete at least one student face enrollment first.",
      );
      return;
    }

    confirmationRef.current = { key: null, count: 0 };
    setConfirmationCount(0);
    setStableResult({
      ...EMPTY_RESULT,
      status: "scanning",
      message: "Live recognition is scanning the camera.",
    });
    recognitionActiveRef.current = true;
    setIsRecognizing(true);
  }

  function stopRecognition() {
    recognitionActiveRef.current = false;
    setIsRecognizing(false);
    setIsAnalyzing(false);
    confirmationRef.current = { key: null, count: 0 };
    setConfirmationCount(0);
  }

  const displayResult = stableResult.status === "idle" ? latestResult : stableResult;

  const statusAppearance = useMemo(() => {
    const appearances = {
      idle: {
        label: "Ready",
        wrapper: "border-slate-200 bg-slate-50",
        badge: "bg-slate-200 text-slate-700",
      },
      scanning: {
        label: "Scanning",
        wrapper: "border-cyan-200 bg-cyan-50",
        badge: "bg-cyan-100 text-cyan-700",
      },
      verifying: {
        label: "Verifying",
        wrapper: "border-cyan-200 bg-cyan-50",
        badge: "bg-cyan-100 text-cyan-700",
      },
      verified: {
        label: "Identity Verified",
        wrapper: "border-emerald-200 bg-emerald-50",
        badge: "bg-emerald-100 text-emerald-700",
      },
      recognized: {
        label: "Potential Match",
        wrapper: "border-cyan-200 bg-cyan-50",
        badge: "bg-cyan-100 text-cyan-700",
      },
      unknown: {
        label: "Unknown Person",
        wrapper: "border-red-200 bg-red-50",
        badge: "bg-red-100 text-red-700",
      },
      ambiguous: {
        label: "Ambiguous Match",
        wrapper: "border-amber-200 bg-amber-50",
        badge: "bg-amber-100 text-amber-700",
      },
      no_face: {
        label: "No Face",
        wrapper: "border-slate-200 bg-slate-50",
        badge: "bg-slate-200 text-slate-700",
      },
      multiple_faces: {
        label: "Multiple Faces",
        wrapper: "border-amber-200 bg-amber-50",
        badge: "bg-amber-100 text-amber-700",
      },
      low_quality: {
        label: "Improve Image",
        wrapper: "border-amber-200 bg-amber-50",
        badge: "bg-amber-100 text-amber-700",
      },
      not_ready: {
        label: "Profiles Required",
        wrapper: "border-amber-200 bg-amber-50",
        badge: "bg-amber-100 text-amber-700",
      },
    };

    return appearances[displayResult.status] || appearances.idle;
  }, [displayResult.status]);

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <p className="text-sm font-semibold text-slate-500">
          Loading recognition workspace...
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
            <h1 className="mt-1 text-xl font-bold">Live Recognition Lab</h1>
          </div>

          <div className="flex gap-3">
            <Link
              href="/liveness"
              className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-sm font-semibold text-[#168aad] transition hover:bg-cyan-100"
            >
              Liveness Lab
            </Link>
            <Link
              href="/students"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
            >
              Students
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
            Known vs Unknown Recognition
          </p>
          <h2 className="mt-4 max-w-4xl text-3xl font-bold leading-tight md:text-5xl">
            Identify registered students from a live webcam feed.
          </h2>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-200 md:text-base">
            This workspace tests identity matching and unknown-person rejection.
            After recognition is stable, continue to the Liveness Lab for
            active challenges and passive anti-spoofing.
          </p>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-3">
          <SummaryCard
            label="Registered Face Profiles"
            value={engineStatus.registered_profiles}
          />
          <SummaryCard
            label="Identity Confirmation"
            value={`${engineStatus.confirmation_frames} frames`}
          />
          <SummaryCard
            label="Recognition Mode"
            value="One person"
          />
        </section>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="grid gap-4 md:grid-cols-3">
            <Rule number="01" text="Keep only one person inside the camera frame." />
            <Rule number="02" text="Look toward the camera and remain still while identity is confirmed." />
            <Rule number="03" text="A similarity score is not a probability; weak and close results are rejected." />
          </div>
        </section>

        <div className="mt-7 grid gap-7 xl:grid-cols-[1.45fr_0.85fr]">
          <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Camera Workspace
                </p>
                <h3 className="mt-2 text-xl font-bold">Live camera</h3>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                    isRecognizing
                      ? "bg-emerald-100 text-emerald-700"
                      : isCameraRunning
                        ? "bg-cyan-100 text-cyan-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {isRecognizing
                    ? "Recognition Active"
                    : isCameraRunning
                      ? "Camera Active"
                      : "Camera Off"}
                </span>

                {isAnalyzing ? (
                  <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-700">
                    Analyzing
                  </span>
                ) : null}
              </div>
            </div>

            <div className="relative aspect-video bg-slate-950">
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-full w-full object-cover"
              />

              {!isCameraRunning ? (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                  <div>
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-2xl font-black text-white ring-1 ring-white/15">
                      SF
                    </div>
                    <p className="mt-4 font-bold text-white">Camera is not active</p>
                    <p className="mt-2 text-sm text-slate-400">
                      Start the camera to open the recognition workspace.
                    </p>
                  </div>
                </div>
              ) : null}

              {isCameraRunning ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-[72%] w-[50%] min-w-52 rounded-[42%] border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(2,6,23,0.15)]" />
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

              {!isRecognizing ? (
                <button
                  type="button"
                  onClick={startRecognition}
                  disabled={!isCameraRunning || !engineStatus.ready}
                  className="rounded-xl bg-[#173f5f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Start Recognition
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecognition}
                  className="rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700"
                >
                  Stop Recognition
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
            <section className={`rounded-[24px] border p-6 shadow-sm ${statusAppearance.wrapper}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Recognition Result
                  </p>
                  <h3 className="mt-2 text-2xl font-bold">
                    {statusAppearance.label}
                  </h3>
                </div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusAppearance.badge}`}>
                  {displayResult.status === "verifying"
                    ? `${Math.min(confirmationCount, engineStatus.confirmation_frames)}/${engineStatus.confirmation_frames}`
                    : statusAppearance.label}
                </span>
              </div>

              <p className="mt-4 text-sm leading-6 text-slate-600">
                {displayResult.message}
              </p>

              {displayResult.student ? (
                <div className="mt-5 rounded-2xl border border-white/70 bg-white/70 p-5">
                  <p className="text-xl font-bold text-slate-900">
                    {displayResult.student.full_name}
                  </p>
                  <p className="mt-2 font-medium text-slate-700">
                    {displayResult.student.seat_number}
                  </p>
                  <p className="mt-2 text-sm text-slate-500">
                    {displayResult.student.program_code} · Semester {displayResult.student.semester_number} · Section {displayResult.student.section_name}
                  </p>
                </div>
              ) : null}

              {displayResult.similarity !== null && displayResult.similarity !== undefined ? (
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <Metric label="Similarity" value={displayResult.similarity.toFixed(4)} />
                  <Metric
                    label="Threshold"
                    value={(displayResult.recognition_threshold ?? engineStatus.recognition_threshold).toFixed(2)}
                  />
                </div>
              ) : null}

              {displayResult.processing_ms ? (
                <p className="mt-4 text-xs font-medium text-slate-500">
                  Latest processing time: {displayResult.processing_ms} ms
                </p>
              ) : null}
            </section>

            <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                    Recent Matches
                  </p>
                  <h3 className="mt-2 text-xl font-bold">Verified in this session</h3>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">
                  {recentMatches.length}
                </span>
              </div>

              <div className="mt-5 space-y-3">
                {recentMatches.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                    No identity has been verified in this camera session.
                  </div>
                ) : (
                  recentMatches.map((match) => (
                    <div
                      key={`${match.student.id}-${match.timestamp}`}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-4"
                    >
                      <p className="font-bold text-slate-900">
                        {match.student.full_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {match.student.seat_number} · similarity {match.similarity.toFixed(4)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>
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
    <div className="rounded-xl bg-white/75 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 font-bold text-slate-900">{value}</p>
    </div>
  );
}
