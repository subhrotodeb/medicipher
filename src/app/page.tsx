"use client";

import { useState } from "react";
import { EmergencyQR } from "@/components/EmergencyQR";
import {
  InputPanel,
  type AudioDraft,
  type ImageDraft,
  type VoiceLanguageHint,
} from "@/components/InputPanel";
import { TriageDashboard } from "@/components/TriageDashboard";
import {
  rasterizeSvgToPngDataUrl,
  SAMPLE_SCENARIOS,
  type SampleScenario,
} from "@/lib/sampleScenarios";
import type {
  TriageApiErrorResponse,
  TriageApiResponse,
  TriageImageInput,
  TriagePipelineInput,
} from "@/types/triage";

export default function HomePage() {
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [images, setImages] = useState<ImageDraft[]>([]);
  const [audio, setAudio] = useState<AudioDraft | null>(null);
  const [voiceLanguage, setVoiceLanguage] =
    useState<VoiceLanguageHint>("Auto-Detect");
  const [bystanderNotes, setBystanderNotes] = useState("");
  const [vitals, setVitals] = useState("");
  const [redactPII, setRedactPII] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUpdatingFollowUp, setIsUpdatingFollowUp] = useState(false);
  const [lastModeUsed, setLastModeUsed] = useState<"live" | "offline_demo">(
    "live"
  );
  const [result, setResult] = useState<TriageApiResponse | null>(null);
  const [apiError, setApiError] = useState<TriageApiErrorResponse | null>(null);

  function handleSelectScenario(scenario: SampleScenario) {
    setActiveScenarioId(scenario.id);
    setImages(
      scenario.images.map((img) => ({
        id: img.artifact_id,
        artifact_id: img.artifact_id,
        artifact_type: img.artifact_type,
        label: img.label,
        mimeType: img.mimeType,
        previewUrl: img.svgDataUri,
        isSvgSample: true,
      }))
    );
    setAudio(null);
    setVoiceLanguage(
      scenario.code === "A"
        ? "Hindi"
        : scenario.code === "C"
          ? "Bengali"
          : "English"
    );
    setBystanderNotes(scenario.bystanderNotes);
    setVitals(scenario.vitals);
    setApiError(null);
  }

  function handleResetAll() {
    setActiveScenarioId(null);
    setImages([]);
    setAudio(null);
    setVoiceLanguage("Auto-Detect");
    setBystanderNotes("");
    setVitals("");
    setResult(null);
    setApiError(null);
  }

  async function buildRequestPayload(
    mode: "live" | "offline_demo",
    overrideNotes?: string
  ): Promise<TriagePipelineInput> {
    const resolvedImages: TriageImageInput[] = await Promise.all(
      images.map(async (img) => {
        let imageData = img.previewUrl;
        if (img.isSvgSample) {
          imageData = await rasterizeSvgToPngDataUrl(img.previewUrl);
        }
        return {
          artifact_id: img.artifact_id,
          artifact_type: img.artifact_type,
          label: img.label,
          mimeType: img.mimeType,
          data: imageData,
        };
      })
    );

    const notesValue = (overrideNotes ?? bystanderNotes).trim();
    const notesWithLangHint =
      notesValue && voiceLanguage !== "Auto-Detect" && !notesValue.includes("Language Hint:")
        ? `${notesValue}\n[Voice Language Hint: ${voiceLanguage}]`
        : notesValue;

    return {
      images: resolvedImages,
      audio: audio
        ? {
            artifact_id: audio.artifact_id,
            label: `${audio.label} (${voiceLanguage})`,
            mimeType: audio.mimeType,
            data: audio.dataUrl,
          }
        : undefined,
      bystanderNotes: notesWithLangHint || undefined,
      vitals: vitals.trim() || undefined,
      redactPII,
      scenarioId: activeScenarioId ?? undefined,
      demoMode: mode === "offline_demo",
    };
  }

  async function executeTriage(
    mode: "live" | "offline_demo",
    overrideNotes?: string,
    isFollowUp = false
  ) {
    setApiError(null);
    if (isFollowUp) setIsUpdatingFollowUp(true);
    else setIsSubmitting(true);

    setLastModeUsed(mode);

    try {
      const payload = await buildRequestPayload(mode, overrideNotes);
      const response = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as
        | TriageApiResponse
        | TriageApiErrorResponse;

      if (!response.ok || !("assessment" in data)) {
        const errPayload =
          "error" in data
            ? data
            : {
                error: "Unexpected error from triage API.",
                code: "UNKNOWN_ERROR",
              };
        setApiError(errPayload);
        return;
      }

      setResult(data);
    } catch (error) {
      setApiError({
        error:
          error instanceof Error
            ? error.message
            : "Network error while contacting /api/triage.",
        code: "NETWORK_ERROR",
      });
    } finally {
      setIsSubmitting(false);
      setIsUpdatingFollowUp(false);
    }
  }

  function handleFollowUp(updateText: string) {
    const updatedNotes = bystanderNotes.trim()
      ? `${bystanderNotes.trim()}\n[FOLLOW-UP] ${updateText}`
      : `[FOLLOW-UP] ${updateText}`;
    setBystanderNotes(updatedNotes);
    void executeTriage(lastModeUsed, updatedNotes, true);
  }

  const activeScenario = SAMPLE_SCENARIOS.find(
    (s) => s.id === activeScenarioId
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500 font-black text-slate-950 shadow-lg"
            >
              MC
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                MediCipher — Multimodal ER Triage Bridge
              </h1>
              <p className="text-xs text-slate-300">
                Messy prescriptions, pill strips, lab slips &amp; multilingual voice
                notes → verified ESI triage &amp; SBAR handoff
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-950/60 px-3 py-1 font-semibold text-emerald-200">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Zero-Hallucination Guardrails Active
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {apiError && (
          <div
            role="alert"
            className="mb-5 flex flex-col gap-3 rounded-2xl border-2 border-red-500/80 bg-red-950/75 p-4 text-red-100 shadow-lg sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-sm font-bold text-white">
                {apiError.error}{" "}
                <span className="font-mono text-xs text-red-300">
                  ({apiError.code})
                </span>
              </p>
              {apiError.setupHint && (
                <p className="mt-1 text-xs text-red-200">{apiError.setupHint}</p>
              )}
              {apiError.details && (
                <p className="mt-1 text-xs text-red-200">{apiError.details}</p>
              )}
            </div>

            {apiError.code === "MISSING_GEMINI_API_KEY" && (
              <button
                type="button"
                onClick={() => void executeTriage("offline_demo")}
                className="shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
              >
                Run Offline Demo Simulation Instead
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <InputPanel
              activeScenarioId={activeScenarioId}
              images={images}
              audio={audio}
              voiceLanguage={voiceLanguage}
              bystanderNotes={bystanderNotes}
              vitals={vitals}
              redactPII={redactPII}
              isSubmitting={isSubmitting}
              onSelectScenario={handleSelectScenario}
              onAddImages={(added) => setImages((prev) => [...prev, ...added].slice(0, 8))}
              onUpdateImageType={(id, artifactType) =>
                setImages((prev) =>
                  prev.map((img) =>
                    img.id === id ? { ...img, artifact_type: artifactType } : img
                  )
                )
              }
              onRemoveImage={(id) =>
                setImages((prev) => prev.filter((img) => img.id !== id))
              }
              onSetAudio={setAudio}
              onChangeVoiceLanguage={setVoiceLanguage}
              onChangeBystanderNotes={setBystanderNotes}
              onChangeVitals={setVitals}
              onToggleRedactPII={setRedactPII}
              onResetAll={handleResetAll}
              onSubmit={(mode) => void executeTriage(mode)}
            />
          </div>

          <div className="flex flex-col gap-5 lg:col-span-7">
            {result ? (
              <>
                <TriageDashboard
                  result={result}
                  isUpdating={isUpdatingFollowUp}
                  onSubmitFollowUp={handleFollowUp}
                />
                <EmergencyQR
                  assessment={result.assessment}
                  piiRedacted={result.meta.piiRedacted}
                />
              </>
            ) : (
              <section
                aria-label="Triage Ready Overview"
                className="flex flex-col justify-center rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-left shadow-xl"
              >
                <span className="inline-flex w-fit items-center rounded-full border border-sky-400/40 bg-sky-950/60 px-3 py-1 text-xs font-bold text-sky-200">
                  Awaiting Multimodal Intake
                </span>
                <h2 className="mt-4 text-2xl font-bold text-white">
                  Instant ER Triage Synthesis &amp; SBAR Handoff
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Select a 1-click Sample Emergency Case on the left—or upload messy
                  prescriptions, pill strips, lab slips, and record a voice note—then
                  choose <strong className="text-white">Run Gemini ER Triage</strong>{" "}
                  or{" "}
                  <strong className="text-amber-200">
                    Run Offline Demo Simulation
                  </strong>
                  .
                </p>

                {activeScenario && (
                  <div className="mt-5 rounded-xl border border-sky-500/40 bg-sky-950/40 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-sky-300">
                      Loaded Scenario {activeScenario.code}: {activeScenario.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-200">
                      Expected Outcome: {activeScenario.expectedOutcomeSummary}
                    </p>
                  </div>
                )}

                <ul className="mt-6 grid grid-cols-1 gap-3 text-xs text-slate-200 sm:grid-cols-2">
                  <li className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <strong className="block text-white">
                      Zero-Hallucination Guardrails
                    </strong>
                    Smudged handwriting &amp; cropped strengths are locked to{" "}
                    <code className="text-red-300">UNVERIFIED / ILLEGIBLE</code> with
                    confidence &lt; 50%.
                  </li>
                  <li className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <strong className="block text-white">
                      Cross-Artifact Safety Checks
                    </strong>
                    Detects fatal drug-symptom-lab conflicts (e.g., Sildenafil +
                    Nitrates, Metformin + elevated Creatinine).
                  </li>
                </ul>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
