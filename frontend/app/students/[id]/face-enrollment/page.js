/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Toast from "../../../components/Toast";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const CAPTURE_PROMPTS = [
  "Look directly at the camera with a neutral expression.",
  "Turn your face slightly to the left.",
  "Turn your face slightly to the right.",
  "Raise your chin slightly while keeping your eyes on the camera.",
  "Lower your chin slightly while keeping your face visible.",
  "Give a small natural smile.",
  "Return to a centered neutral position.",
  "Final centered sample—keep still and look into the camera.",
  "Optional extra sample with a slight left angle.",
  "Optional extra sample with a slight right angle.",
  "Optional extra sample with a neutral expression.",
  "Optional final sample—center your face and keep still.",
];

async function readResponse(response) {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.detail || "The request could not be completed.",
    );
  }

  return data;
}

export default function FaceEnrollmentPage() {
  const params = useParams();
  const studentId = params.id;

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((type, message, title) => {
    setToast({ type, message, title });
  }, []);

  const closeToast = useCallback(() => {
    setToast(null);
  }, []);

  const loadEnrollment = useCallback(async () => {
    if (!studentId) {
      return;
    }

    try {
      const response = await fetch(
        `${API_URL}/api/face-enrollment/${studentId}`,
        { cache: "no-store" },
      );

      const responseData = await readResponse(response);
      setData(responseData);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsLoading(false);
    }
  }, [studentId, showToast]);

  const stopCamera = useCallback(() => {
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
    loadEnrollment();

    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, [loadEnrollment]);

  const currentPrompt = useMemo(() => {
    const count = data?.profile?.sample_count || 0;
    return CAPTURE_PROMPTS[Math.min(count, CAPTURE_PROMPTS.length - 1)];
  }, [data]);

  const progressPercentage = useMemo(() => {
    if (!data) {
      return 0;
    }

    return Math.min(
      100,
      Math.round(
        (data.profile.sample_count / data.profile.required_samples) * 100,
      ),
    );
  }, [data]);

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

  async function captureSample() {
    if (!videoRef.current || !canvasRef.current || !isCameraRunning) {
      showToast("error", "Start the camera before capturing a face sample.");
      return;
    }

    if (!data?.engine?.model_available) {
      showToast(
        "error",
        `The buffalo_m model pack is missing from ${data?.engine?.model_directory || "the InsightFace model directory"}.`,
      );
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!width || !height) {
      showToast("error", "The webcam frame is not ready yet. Wait a moment and try again.");
      return;
    }

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    context.drawImage(video, 0, 0, width, height);

    try {
      setIsCapturing(true);

      const imageBlob = await new Promise((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", 0.94);
      });

      if (!imageBlob) {
        throw new Error("The browser could not create a camera image.");
      }

      const formData = new FormData();
      formData.append(
        "file",
        imageBlob,
        `student-${studentId}-face-sample.jpg`,
      );

      const response = await fetch(
        `${API_URL}/api/face-enrollment/${studentId}/samples`,
        {
          method: "POST",
          body: formData,
        },
      );

      const responseData = await readResponse(response);
      setData(responseData.enrollment);

      if (responseData.duplicate_warning) {
        const duplicate = responseData.duplicate_warning;
        showToast(
          "warning",
          `${duplicate.message} Possible match: ${duplicate.matched_student.full_name} (${duplicate.matched_student.seat_number}).`,
          "Identity verification required",
        );
      } else {
        showToast(
          responseData.enrollment.profile.is_ready ? "success" : "success",
          responseData.message,
          responseData.enrollment.profile.is_ready
            ? "Face enrollment ready"
            : "Sample accepted",
        );
      }
    } catch (requestError) {
      showToast("error", requestError.message, "Sample rejected");
    } finally {
      setIsCapturing(false);
    }
  }

  async function resetEnrollment() {
    const confirmed = window.confirm(
      "Delete every captured face sample for this student and restart enrollment?",
    );

    if (!confirmed) {
      return;
    }

    try {
      setIsResetting(true);

      const response = await fetch(
        `${API_URL}/api/face-enrollment/${studentId}`,
        { method: "DELETE" },
      );

      const responseData = await readResponse(response);
      setData(responseData.enrollment);
      showToast("success", responseData.message);
    } catch (requestError) {
      showToast("error", requestError.message);
    } finally {
      setIsResetting(false);
    }
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <p className="text-sm font-semibold text-slate-500">
          Loading face enrollment...
        </p>
      </main>
    );
  }

  if (!data?.student) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f7fb]">
        <div className="text-center">
          <p className="font-bold text-slate-900">
            Student face enrollment could not be loaded.
          </p>
          <Link
            href="/students"
            className="mt-4 inline-flex text-sm font-bold text-[#168aad]"
          >
            Back to Students
          </Link>
        </div>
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
            <h1 className="mt-1 text-xl font-bold">Face Enrollment</h1>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href={`/students/${studentId}`}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
            >
              Manage Courses
            </Link>
            <Link
              href="/students"
              className="rounded-xl bg-[#173f5f] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Student Directory
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] p-5 md:p-8">
        <section className="overflow-hidden rounded-[28px] bg-[#173f5f] p-7 text-white shadow-xl shadow-slate-300/60 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
            One-Time Biometric Registration
          </p>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="text-3xl font-bold md:text-5xl">
                {data.student.full_name}
              </h2>
              <p className="mt-3 text-sm text-slate-200 md:text-base">
                {data.student.seat_number} · {data.student.program_code} ·
                Semester {data.student.semester_number} · Section{" "}
                {data.student.section_name}
              </p>
            </div>

            <span
              className={`rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wide ring-1 ${
                data.profile.is_ready
                  ? "bg-emerald-400/15 text-emerald-100 ring-emerald-300/30"
                  : "bg-amber-400/15 text-amber-100 ring-amber-300/30"
              }`}
            >
              {data.profile.is_ready ? "Face Registered" : "Enrollment Pending"}
            </span>
          </div>
        </section>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                Capture Rules
              </p>
              <h3 className="mt-2 text-2xl font-bold">
                Prepare a clear and reliable face dataset
              </h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
                Follow these checks for every capture. A sample is stored only
                after face detection, image-quality validation, and embedding
                generation succeed.
              </p>
            </div>

            <span
              className={`rounded-full px-4 py-2 text-xs font-bold ring-1 ${
                data.engine.model_available
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-red-50 text-red-700 ring-red-200"
              }`}
            >
              {data.engine.model_available
                ? "AI engine ready"
                : "AI model missing"}
            </span>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[
              {
                number: "01",
                title: "One person only",
                description:
                  "Only the selected student should remain visible inside the camera frame.",
              },
              {
                number: "02",
                title: "Complete face",
                description:
                  "Keep the forehead, cheeks, and chin fully inside the on-screen guide.",
              },
              {
                number: "03",
                title: "Clear lighting",
                description:
                  "Use balanced front lighting and avoid harsh shadows or direct glare.",
              },
              {
                number: "04",
                title: "Remain still",
                description:
                  "Pause briefly during capture so the accepted image remains sharp.",
              },
              {
                number: "05",
                title: "Follow the pose",
                description:
                  "Complete the small left, right, up, down, smile, and centered variations.",
              },
              {
                number: "06",
                title: "Real student only",
                description:
                  "Do not enroll printed photographs, mobile screens, or replayed videos.",
              },
            ].map((rule) => (
              <article
                key={rule.number}
                className="group rounded-2xl border border-slate-200 bg-slate-50 p-5 transition hover:border-cyan-200 hover:bg-cyan-50/40"
              >
                <div className="flex items-start gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#173f5f] text-xs font-bold text-white shadow-sm">
                    {rule.number}
                  </span>
                  <div>
                    <h4 className="font-bold text-slate-900">
                      {rule.title}
                    </h4>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      {rule.description}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {!data.engine.model_available ? (
            <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-800">
                Buffalo-M model pack is unavailable
              </p>
              <p className="mt-2 break-all text-xs leading-5 text-red-700">
                Expected at: {data.engine.model_directory}
              </p>
            </div>
          ) : null}
        </section>

        <div className="mt-7 grid items-start gap-7 xl:grid-cols-[1.35fr_0.65fr]">
          <section className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Live Camera
                </p>
                <h3 className="mt-2 text-2xl font-bold">
                  Position the student inside the guide
                </h3>
              </div>

              <span
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  isCameraRunning
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {isCameraRunning ? "Camera Active" : "Camera Off"}
              </span>
            </div>

            <div className="relative mt-6 aspect-video overflow-hidden rounded-2xl bg-slate-950">
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-full w-full object-cover"
                style={{ transform: "scaleX(-1)" }}
              />

              {!isCameraRunning ? (
                <div className="absolute inset-0 flex items-center justify-center px-6 text-center">
                  <div>
                    <p className="font-bold text-white">Camera is not active</p>
                    <p className="mt-2 text-sm leading-6 text-slate-400">
                      Start the camera and allow browser permission to begin
                      face enrollment.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[72%] w-[42%] min-w-[180px] rounded-[48%] border-2 border-dashed border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.28)]" />
              </div>
            </div>

            <canvas ref={canvasRef} className="hidden" />

            <div className="mt-5 rounded-2xl border border-cyan-200 bg-cyan-50 p-4">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#168aad]">
                Current instruction
              </p>
              <p className="mt-2 font-semibold text-slate-900">
                {currentPrompt}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={startCamera}
                className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-[#168aad] hover:text-[#168aad]"
              >
                {isCameraRunning ? "Restart Camera" : "Start Camera"}
              </button>

              <button
                type="button"
                onClick={captureSample}
                disabled={
                  !isCameraRunning ||
                  isCapturing ||
                  !data.profile.can_capture_more
                }
                className="rounded-xl bg-[#173f5f] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#12334d] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCapturing
                  ? "Analyzing Sample..."
                  : data.profile.can_capture_more
                    ? "Capture Sample"
                    : "Maximum Samples Captured"}
              </button>

              <button
                type="button"
                onClick={stopCamera}
                disabled={!isCameraRunning}
                className="rounded-xl px-5 py-3 text-sm font-bold text-slate-500 transition hover:bg-slate-100 disabled:opacity-40"
              >
                Stop Camera
              </button>
            </div>
          </section>

          <aside className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8 xl:sticky xl:top-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                  Enrollment Progress
                </p>
                <h3 className="mt-2 text-2xl font-bold">
                  Face dataset status
                </h3>
              </div>

              <span
                className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide ${
                  data.profile.is_ready
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                {data.profile.is_ready ? "Ready" : "In progress"}
              </span>
            </div>

            <div className="mt-7 rounded-3xl bg-[#173f5f] p-6 text-white">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200">
                    Required progress
                  </p>
                  <p className="mt-3 text-4xl font-bold">
                    {data.profile.sample_count}
                    <span className="text-xl text-slate-300">
                      /{data.profile.required_samples}
                    </span>
                  </p>
                </div>

                <p className="text-2xl font-bold text-cyan-200">
                  {progressPercentage}%
                </p>
              </div>

              <div className="mt-5 h-3 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-cyan-300 transition-all duration-300"
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>

              <p className="mt-4 text-xs leading-5 text-slate-300">
                Capture at least {data.profile.required_samples} accepted
                samples to complete registration.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Accepted
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {data.profile.sample_count}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Maximum
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {data.profile.maximum_samples}
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-cyan-200 bg-cyan-50 p-4">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#168aad]">
                Next requested sample
              </p>
              <p className="mt-2 text-sm font-semibold leading-6 text-slate-900">
                {currentPrompt}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  AI processing
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  SCRFD detection and ArcFace embedding
                </p>
              </div>
              <span
                className={`h-3 w-3 rounded-full ${
                  data.engine.model_available
                    ? "bg-emerald-500"
                    : "bg-red-500"
                }`}
              />
            </div>

            {data.profile.sample_count > 0 ? (
              <button
                type="button"
                onClick={resetEnrollment}
                disabled={isResetting}
                className="mt-6 w-full rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isResetting ? "Resetting..." : "Reset Face Enrollment"}
              </button>
            ) : (
              <p className="mt-6 rounded-xl bg-slate-50 px-4 py-3 text-center text-xs leading-5 text-slate-500">
                The reset option becomes available after the first accepted
                sample.
              </p>
            )}
          </aside>
        </div>

        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#168aad]">
                Accepted Samples
              </p>
              <h3 className="mt-2 text-2xl font-bold">Enrollment gallery</h3>
            </div>
            <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-600">
              {data.samples.length} captured
            </span>
          </div>

          <div className="mt-7 grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {data.samples.map((sample) => (
              <article
                key={sample.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50"
              >
                <img
                  src={`${API_URL}${sample.image_url}`}
                  alt={`Accepted face sample ${sample.sample_number}`}
                  className="aspect-square w-full object-cover"
                />
                <div className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-bold text-slate-900">
                      Sample {sample.sample_number}
                    </p>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-700">
                      Accepted
                    </span>
                  </div>
                  <div className="mt-3 space-y-1 text-xs text-slate-500">
                    <p>Detection: {sample.detection_score}</p>
                    <p>Sharpness: {sample.blur_score}</p>
                    <p>Brightness: {sample.brightness}</p>
                  </div>
                </div>
              </article>
            ))}

            {data.samples.length === 0 ? (
              <div className="sm:col-span-2 md:col-span-3 xl:col-span-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">
                No accepted face samples yet.
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
