"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { SAMPLE_SCENARIOS, type SampleScenario } from "@/lib/sampleScenarios";
import type {
  AllowedAudioMimeType,
  AllowedImageMimeType,
  ArtifactType,
} from "@/types/triage";

export type VoiceLanguageHint = "Auto-Detect" | "English" | "Hindi" | "Bengali";

export interface ImageDraft {
  id: string;
  artifact_id: string;
  artifact_type: Exclude<ArtifactType, "voice_note">;
  label: string;
  mimeType: AllowedImageMimeType;
  previewUrl: string;
  isSvgSample?: boolean;
}

export interface AudioDraft {
  artifact_id: string;
  label: string;
  mimeType: AllowedAudioMimeType;
  dataUrl: string;
  durationSec: number;
}

interface InputPanelProps {
  activeScenarioId: string | null;
  images: ImageDraft[];
  audio: AudioDraft | null;
  voiceLanguage: VoiceLanguageHint;
  bystanderNotes: string;
  vitals: string;
  redactPII: boolean;
  isSubmitting: boolean;
  onSelectScenario: (scenario: SampleScenario) => void;
  onAddImages: (newImages: ImageDraft[]) => void;
  onUpdateImageType: (
    id: string,
    artifactType: Exclude<ArtifactType, "voice_note">
  ) => void;
  onRemoveImage: (id: string) => void;
  onSetAudio: (audio: AudioDraft | null) => void;
  onChangeVoiceLanguage: (lang: VoiceLanguageHint) => void;
  onChangeBystanderNotes: (notes: string) => void;
  onChangeVitals: (vitals: string) => void;
  onToggleRedactPII: (next: boolean) => void;
  onResetAll: () => void;
  onSubmit: (mode: "live" | "offline_demo") => void;
}

const ACCEPTED_IMAGE_TYPES = new Set<AllowedImageMimeType>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_CLIENT_IMAGE_BYTES = 4 * 1024 * 1024;

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Unexpected FileReader result"));
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function pickSupportedRecorderMime(): {
  recorderMime: string;
  apiMime: AllowedAudioMimeType;
} {
  if (typeof MediaRecorder === "undefined") {
    return { recorderMime: "audio/webm", apiMime: "audio/webm" };
  }
  if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
    return { recorderMime: "audio/webm;codecs=opus", apiMime: "audio/webm" };
  }
  if (MediaRecorder.isTypeSupported("audio/webm")) {
    return { recorderMime: "audio/webm", apiMime: "audio/webm" };
  }
  return { recorderMime: "", apiMime: "audio/webm" };
}

export function InputPanel({
  activeScenarioId,
  images,
  audio,
  voiceLanguage,
  bystanderNotes,
  vitals,
  redactPII,
  isSubmitting,
  onSelectScenario,
  onAddImages,
  onUpdateImageType,
  onRemoveImage,
  onSetAudio,
  onChangeVoiceLanguage,
  onChangeBystanderNotes,
  onChangeVitals,
  onToggleRedactPII,
  onResetAll,
  onSubmit,
}: InputPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  async function processFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);

    const added: ImageDraft[] = [];
    const errors: string[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (!file) continue;

      const mime = file.type as AllowedImageMimeType;
      if (!ACCEPTED_IMAGE_TYPES.has(mime)) {
        errors.push(`"${file.name}" skipped (use JPEG, PNG, or WebP).`);
        continue;
      }

      if (file.size > MAX_CLIENT_IMAGE_BYTES) {
        errors.push(`"${file.name}" exceeds 4 MB limit.`);
        continue;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        added.push({
          id: uid,
          artifact_id: `upload_${images.length + added.length + 1}`,
          artifact_type: "prescription",
          label: file.name.replace(/\.[^.]+$/, "") || "Uploaded Document",
          mimeType: mime,
          previewUrl: dataUrl,
        });
      } catch {
        errors.push(`Could not read "${file.name}".`);
      }
    }

    if (errors.length > 0) {
      setUploadError(errors.join(" "));
    }
    if (added.length > 0) {
      onAddImages(added);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    void processFiles(event.dataTransfer.files);
  }

  async function startRecording() {
    setMicError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicError(
        "Voice recording is unavailable in this browser. Use the bystander text box below instead."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const { recorderMime, apiMime } = pickSupportedRecorderMime();
      const recorder = recorderMime
        ? new MediaRecorder(stream, { mimeType: recorderMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      let elapsed = 0;
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: apiMime });
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }

        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            onSetAudio({
              artifact_id: "voice_note_1",
              label: `Voice Note (${voiceLanguage})`,
              mimeType: apiMime,
              dataUrl: reader.result,
              durationSec: Math.max(1, elapsed),
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        elapsed += 1;
        setRecordingSeconds(elapsed);
      }, 1000);
    } catch {
      setMicError(
        "Microphone permission denied or no audio device found. You can still type bystander notes below."
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  const hasAnyInput =
    images.length > 0 ||
    audio !== null ||
    bystanderNotes.trim().length > 0 ||
    vitals.trim().length > 0;

  return (
    <section
      aria-label="Emergency Multimodal Intake Panel"
      className="flex flex-col gap-5 rounded-2xl border border-slate-700/90 bg-slate-900/95 p-5 shadow-2xl"
    >
      {/* Top Bar: 1-Click Sample Emergency Cases */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold tracking-tight text-white">
              1-Click Sample Emergency Cases
            </h2>
            <p className="text-xs text-slate-300">
              Load realistic multimodal artifacts immediately—zero external setup required.
            </p>
          </div>
          {hasAnyInput && (
            <button
              type="button"
              onClick={onResetAll}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-600 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
            >
              Clear All
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Sample emergency scenarios"
          className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          {SAMPLE_SCENARIOS.map((scenario) => {
            const isSelected = activeScenarioId === scenario.id;
            return (
              <button
                key={scenario.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectScenario(scenario)}
                disabled={isSubmitting}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50 ${
                  isSelected
                    ? "border-sky-400 bg-sky-950/70 ring-1 ring-sky-400"
                    : "border-slate-700 bg-slate-950/70 hover:border-slate-500 hover:bg-slate-800/70"
                }`}
              >
                <span className="inline-flex items-center rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-bold tracking-wide text-sky-300">
                  CASE {scenario.code} • {scenario.badge}
                </span>
                <span className="mt-1.5 text-xs font-semibold text-white">
                  {scenario.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Drag-and-Drop + Camera Photo Intake */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="medical-image-upload"
            className="text-sm font-semibold text-white"
          >
            Medical Artifacts (Prescriptions, Pill Strips, Lab Slips)
          </label>
          <span className="text-xs text-slate-300">{images.length}/8 attached</span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-2 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition ${
            isDragging
              ? "border-sky-400 bg-sky-950/40"
              : "border-slate-600 bg-slate-950/60 hover:border-slate-500"
          }`}
        >
          <p className="text-sm font-medium text-slate-100">
            Drag &amp; drop messy prescriptions, blister strips, or lab reports
          </p>
          <p className="mt-1 text-xs text-slate-300">
            Supports JPEG, PNG, WebP up to 4 MB per photo
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white ring-1 ring-slate-600 transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            >
              Browse Photos
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
            >
              Capture Camera Photo
            </button>
          </div>

          <input
            ref={fileInputRef}
            id="medical-image-upload"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(e) => {
              void processFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            aria-label="Capture photo with device camera"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              void processFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {uploadError && (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-red-500/60 bg-red-950/60 px-3 py-2 text-xs font-medium text-red-200"
          >
            {uploadError}
          </p>
        )}

        {images.length > 0 && (
          <ul
            aria-label="Uploaded medical artifact previews"
            className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {images.map((img) => (
              <li
                key={img.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-700 bg-slate-950/90 p-2.5"
              >
                <div className="relative h-32 w-full overflow-hidden rounded-lg border border-slate-800 bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.previewUrl}
                    alt={`${img.label} (${img.artifact_type})`}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">
                      {img.label}
                    </p>
                    <label className="sr-only" htmlFor={`type-${img.id}`}>
                      Artifact type for {img.label}
                    </label>
                    <select
                      id={`type-${img.id}`}
                      value={img.artifact_type}
                      onChange={(e) =>
                        onUpdateImageType(
                          img.id,
                          e.target.value as Exclude<ArtifactType, "voice_note">
                        )
                      }
                      className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <option value="prescription">Prescription</option>
                      <option value="pill_strip">Pill Strip / Slip</option>
                      <option value="lab_report">Lab Report</option>
                      <option value="clinical_photo">Clinical Photo</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${img.label}`}
                    onClick={() => onRemoveImage(img.id)}
                    className="self-start rounded-lg border border-red-500/50 bg-red-950/50 px-2.5 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-900/70 focus-visible:outline-2 focus-visible:outline-red-400"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Native Browser Voice Recorder */}
      <div className="rounded-xl border border-slate-700 bg-slate-950/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Multilingual Voice Note (MediaRecorder)
            </h3>
            <p className="text-xs text-slate-300">
              Record panicked patient/bystander speech in Hindi, Bengali, or English.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="voice-lang-select"
              className="text-xs font-medium text-slate-200"
            >
              Language Hint
            </label>
            <select
              id="voice-lang-select"
              value={voiceLanguage}
              onChange={(e) =>
                onChangeVoiceLanguage(e.target.value as VoiceLanguageHint)
              }
              className="rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <option value="Auto-Detect">Auto-Detect</option>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Bengali">Bengali</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          {!isRecording ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300 disabled:opacity-50"
            >
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-white" />
              Record Voice Note
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-xs bg-slate-950" />
              Stop Recording ({formatTimer(recordingSeconds)})
            </button>
          )}

          {isRecording && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-950/60 px-3 py-1.5"
            >
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-rose-400" />
              <div aria-hidden="true" className="flex items-end gap-0.5 h-4">
                <span className="w-1 animate-pulse rounded bg-rose-300 h-2" />
                <span className="w-1 animate-pulse rounded bg-rose-400 h-4" />
                <span className="w-1 animate-pulse rounded bg-rose-300 h-3" />
                <span className="w-1 animate-pulse rounded bg-rose-400 h-4" />
                <span className="w-1 animate-pulse rounded bg-rose-300 h-2" />
              </div>
              <span className="font-mono text-xs font-bold text-rose-100">
                REC {formatTimer(recordingSeconds)}
              </span>
            </div>
          )}

          {audio && !isRecording && (
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/40 px-3 py-2">
              <audio
                controls
                src={audio.dataUrl}
                aria-label="Recorded voice note playback"
                className="h-8 max-w-xs"
              />
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-emerald-200">
                  {formatTimer(audio.durationSec)} • {voiceLanguage}
                </span>
                <button
                  type="button"
                  onClick={() => onSetAudio(null)}
                  className="rounded-md border border-slate-600 px-2 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  Discard
                </button>
              </div>
            </div>
          )}
        </div>

        {micError && (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-amber-500/60 bg-amber-950/60 px-3 py-2 text-xs text-amber-100"
          >
            {micError}
          </p>
        )}
      </div>

      {/* Bystander Symptoms + Vitals */}
      <div className="grid grid-cols-1 gap-3">
        <div>
          <label
            htmlFor="intake-vitals"
            className="block text-sm font-semibold text-white"
          >
            EMS / Field Vitals &amp; Patient Demographics
          </label>
          <input
            id="intake-vitals"
            type="text"
            value={vitals}
            onChange={(e) => onChangeVitals(e.target.value)}
            placeholder="e.g., Age: 62M | BP: 88/56 mmHg | HR: 114 bpm | SpO2: 93% RA"
            className="mt-1.5 w-full rounded-xl border border-slate-600 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-sky-400"
          />
        </div>

        <div>
          <label
            htmlFor="bystander-notes"
            className="block text-sm font-semibold text-white"
          >
            Bystander / Caregiver Symptoms (English, Hindi, or Bengali)
          </label>
          <textarea
            id="bystander-notes"
            rows={3}
            value={bystanderNotes}
            onChange={(e) => onChangeBystanderNotes(e.target.value)}
            placeholder='e.g., "Papa ko bahut tez chest pain aur paseena aa raha hai..." or "Maa khub durbol hoye geche..."'
            className="mt-1.5 w-full rounded-xl border border-slate-600 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-sky-400"
          />
        </div>
      </div>

      {/* Privacy Redact PII Switch */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-3">
        <div>
          <span id="redact-pii-label" className="text-sm font-semibold text-white">
            Privacy: Redact PII for ER Share
          </span>
          <p id="redact-pii-desc" className="text-xs text-slate-300">
            Strips patient name, phone, and address while preserving age, sex, and vitals.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={redactPII}
          aria-labelledby="redact-pii-label"
          aria-describedby="redact-pii-desc"
          onClick={() => onToggleRedactPII(!redactPII)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
            redactPII
              ? "border-emerald-400 bg-emerald-600"
              : "border-slate-500 bg-slate-700"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
              redactPII ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={() => onSubmit("live")}
          disabled={isSubmitting || !hasAnyInput}
          className="flex-1 rounded-xl bg-sky-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg transition hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? "Synthesizing ER Triage..." : "Run Gemini ER Triage"}
        </button>

        <button
          type="button"
          onClick={() => onSubmit("offline_demo")}
          disabled={isSubmitting || !hasAnyInput}
          className="rounded-xl border border-amber-400/70 bg-amber-950/70 px-4 py-3 text-sm font-bold text-amber-100 transition hover:bg-amber-900/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Run Offline Demo Simulation
        </button>
      </div>
    </section>
  );
}
