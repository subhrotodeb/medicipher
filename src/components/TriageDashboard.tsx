"use client";

import { useState, type FormEvent } from "react";
import {
  UNVERIFIED_SENTINEL,
  type SourceReference,
  type TriageApiResponse,
  type TriageAssessment,
  type VerifiedMedication,
} from "@/types/triage";

interface TriageDashboardProps {
  result: TriageApiResponse;
  isUpdating: boolean;
  onSubmitFollowUp: (updateText: string) => void;
}

const FOLLOW_UP_QUICK_CHIPS = [
  "BP is 85/50 mmHg",
  "SpO2 dropped to 86% on room air",
  "Patient became lethargic / confused",
  "Repeat Fingerstick Glucose 460 mg/dL",
];

function getEsiBannerStyles(esiLevel: number) {
  if (esiLevel <= 2) {
    return {
      container: "border-red-500 bg-red-950/90 text-white",
      badge: "bg-red-600 text-white ring-1 ring-red-300",
      accent: "text-red-200",
    };
  }
  if (esiLevel === 3) {
    return {
      container: "border-amber-400 bg-amber-950/85 text-white",
      badge: "bg-amber-400 text-slate-950 ring-1 ring-amber-200",
      accent: "text-amber-200",
    };
  }
  return {
    container: "border-emerald-400 bg-emerald-950/85 text-white",
    badge: "bg-emerald-500 text-slate-950 ring-1 ring-emerald-200",
    accent: "text-emerald-200",
  };
}

function deriveHospitalSpecialty(assessment: TriageAssessment): string {
  const combined = [
    assessment.chief_complaint,
    assessment.sbar_handoff.assessment,
    assessment.sbar_handoff.recommendation,
    ...assessment.critical_red_flags.map((f) => `${f.flag} ${f.immediate_action}`),
  ]
    .join(" ")
    .toLowerCase();

  if (
    combined.includes("cath lab") ||
    combined.includes("stemi") ||
    combined.includes("acs") ||
    combined.includes("chest pain")
  ) {
    return "Cardiac Cath Lab / Coronary Care Unit (PCI Center)";
  }
  if (combined.includes("stroke") || combined.includes("hemiparesis") || combined.includes("slurred")) {
    return "Comprehensive Stroke Center / Neuro-ICU";
  }
  if (
    combined.includes("lactic acidosis") ||
    combined.includes("dka") ||
    combined.includes("creatinine") ||
    combined.includes("nephrology")
  ) {
    return "Acute Metabolic ICU / Nephrology Stabilization";
  }
  if (combined.includes("pediatric") || combined.includes("4-year-old") || combined.includes("child")) {
    return "Pediatric Emergency / Acute Care Bay";
  }
  if (assessment.esi_level <= 2) {
    return "Level-1 ER Resuscitation Bay";
  }
  return "General Emergency Acute Triage Bay";
}

function getMedicationBadge(med: VerifiedMedication): {
  label: "VERIFIED" | "NEEDS_HUMAN_REVIEW" | "ILLEGIBLE";
  className: string;
} {
  const isIllegible =
    med.status === UNVERIFIED_SENTINEL ||
    med.name === UNVERIFIED_SENTINEL ||
    med.dosage === UNVERIFIED_SENTINEL ||
    med.frequency === UNVERIFIED_SENTINEL ||
    med.confidence_score < 0.5;

  if (isIllegible) {
    return {
      label: "ILLEGIBLE",
      className: "border-red-400/70 bg-red-950 text-red-200",
    };
  }

  if (med.status === "PARTIAL" || med.confidence_score < 0.75 || Boolean(med.ambiguity_notes)) {
    return {
      label: "NEEDS_HUMAN_REVIEW",
      className: "border-amber-400/70 bg-amber-950 text-amber-200",
    };
  }

  return {
    label: "VERIFIED",
    className: "border-emerald-400/70 bg-emerald-950 text-emerald-200",
  };
}

function SourceEvidenceList({ sources }: { sources: SourceReference[] }) {
  if (!sources || sources.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-col gap-1.5 border-t border-slate-700/80 pt-2">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
        Source Evidence
      </span>
      <ul className="flex flex-col gap-1">
        {sources.map((src, idx) => (
          <li
            key={`${src.artifact_id}-${idx}`}
            className="flex flex-wrap items-baseline gap-1.5 text-xs text-slate-200"
          >
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300">
              {src.artifact_id} ({src.artifact_type})
            </span>
            <span className="text-slate-100">&ldquo;{src.excerpt_or_observation}&rdquo;</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TriageDashboard({
  result,
  isUpdating,
  onSubmitFollowUp,
}: TriageDashboardProps) {
  const [followUpInput, setFollowUpInput] = useState("");
  const { assessment, meta } = result;
  const esiStyles = getEsiBannerStyles(assessment.esi_level);
  const recommendedSpecialty = deriveHospitalSpecialty(assessment);

  function handleFollowUpSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = followUpInput.trim();
    if (!trimmed || isUpdating) return;
    onSubmitFollowUp(trimmed);
    setFollowUpInput("");
  }

  return (
    <section
      aria-label="Structured ER Triage Dashboard"
      aria-live="polite"
      className="flex flex-col gap-5"
    >
      {/* 1. ESI Urgency Header Banner */}
      <div
        className={`rounded-2xl border-2 p-5 shadow-2xl ${esiStyles.container}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center rounded-lg px-3 py-1 text-sm font-extrabold tracking-wide ${esiStyles.badge}`}
            >
              ESI LEVEL {assessment.esi_level} — {assessment.esi_label.toUpperCase()}
            </span>

            <span
              className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${
                assessment.review_status === "NEEDS_HUMAN_REVIEW"
                  ? "border-amber-300 bg-amber-950/90 text-amber-100"
                  : "border-emerald-300/70 bg-emerald-950/80 text-emerald-100"
              }`}
            >
              {assessment.review_status}
            </span>

            {meta.piiRedacted && (
              <span className="inline-flex items-center rounded-lg border border-sky-300/70 bg-sky-950/80 px-2.5 py-1 text-xs font-bold text-sky-100">
                PII REDACTED
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-200">
            <span className="rounded-md bg-black/35 px-2 py-1 font-mono">
              {meta.mode === "offline_demo" ? "OFFLINE DEMO" : "LIVE GEMINI"} •{" "}
              {meta.modelUsed}
            </span>
            <span className="rounded-md bg-black/35 px-2 py-1 font-mono">
              {meta.latencyMs} ms
            </span>
            <span className="rounded-md bg-black/35 px-2 py-1 font-mono">
              Conf: {Math.round(assessment.overall_confidence_score * 100)}%
            </span>
          </div>
        </div>

        <h2 className="mt-3 text-xl font-bold leading-snug text-white">
          {assessment.chief_complaint}
        </h2>
        <p className={`mt-1.5 text-sm leading-relaxed ${esiStyles.accent}`}>
          {assessment.esi_rationale}
        </p>

        {/* Recommended Hospital Specialty */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/20 bg-black/30 px-4 py-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Recommended Destination / Specialty
            </span>
            <p className="text-sm font-bold text-white">{recommendedSpecialty}</p>
          </div>
          <div className="text-right">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Artifacts Synthesized
            </span>
            <p className="text-sm font-bold text-white">{meta.artifactCount}</p>
          </div>
        </div>

        {/* Translated Voice Note / Symptom Context */}
        {assessment.voice_translations.length > 0 && (
          <div className="mt-3 rounded-xl border border-white/20 bg-black/35 p-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Multilingual Voice / Symptom Translation
            </h3>
            <div className="mt-2 flex flex-col gap-2.5">
              {assessment.voice_translations.map((vt, idx) => (
                <div key={idx} className="text-xs leading-relaxed">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-white/15 px-2 py-0.5 font-semibold text-white">
                      {vt.detected_language}
                    </span>
                    <span className="italic text-slate-200">
                      &ldquo;{vt.original_snippet}&rdquo;
                    </span>
                  </div>
                  <p className="mt-1 font-semibold text-white">
                    Clinical Translation: {vt.clinical_english_translation}
                  </p>
                  {vt.extracted_symptoms.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {vt.extracted_symptoms.map((sym) => (
                        <span
                          key={sym}
                          className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white"
                        >
                          {sym}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Verification Gaps Banner (Guardrail Output) */}
      {assessment.verification_gaps.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-amber-400 bg-amber-950/70 p-4 text-amber-50 shadow-lg"
        >
          <h3 className="text-sm font-bold uppercase tracking-wide text-amber-200">
            Human Clinician Verification Required (Zero-Hallucination Guardrail)
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-100">
            {assessment.verification_gaps.map((gap, idx) => (
              <li key={idx}>{gap}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 2. Critical Red Flags & Contraindications */}
      <div className="rounded-2xl border border-slate-700 bg-slate-900/95 p-5 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">
            Critical Red Flags &amp; Drug/Lab Conflicts
          </h3>
          <span className="rounded-full bg-red-950 px-2.5 py-0.5 text-xs font-bold text-red-200 ring-1 ring-red-500/50">
            {assessment.critical_red_flags.length +
              assessment.contraindications_and_interactions.length}{" "}
            Alerts
          </span>
        </div>

        {assessment.critical_red_flags.length === 0 &&
        assessment.contraindications_and_interactions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-300">
            No critical red flags or drug-lab conflicts identified in submitted artifacts.
          </p>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {assessment.critical_red_flags.map((flag, idx) => (
              <article
                key={`flag-${idx}`}
                className={`rounded-xl border p-4 ${
                  flag.severity === "CRITICAL"
                    ? "border-red-500/80 bg-red-950/55"
                    : "border-amber-500/70 bg-amber-950/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white">{flag.flag}</h4>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                      flag.severity === "CRITICAL"
                        ? "bg-red-600 text-white"
                        : "bg-amber-400 text-slate-950"
                    }`}
                  >
                    {flag.severity}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {flag.clinical_rationale}
                </p>
                <p className="mt-2 rounded-lg bg-slate-950/80 px-3 py-2 text-xs font-semibold text-sky-200">
                  Immediate Action: {flag.immediate_action}
                </p>
                <SourceEvidenceList sources={flag.sources} />
              </article>
            ))}

            {assessment.contraindications_and_interactions.map((conflict, idx) => (
              <article
                key={`conflict-${idx}`}
                className="rounded-xl border border-rose-500/75 bg-rose-950/45 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white">
                    Drug / Lab Conflict: {conflict.interacting_agents.join(" + ")}
                  </h4>
                  <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                    {conflict.severity} CONFLICT
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                  {conflict.risk_description}
                </p>
                <p className="mt-2 rounded-lg bg-slate-950/80 px-3 py-2 text-xs font-semibold text-amber-200">
                  Precaution: {conflict.recommended_precaution}
                </p>
                <SourceEvidenceList sources={conflict.sources} />
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 3. Verified Medication & History Table */}
      <div className="rounded-2xl border border-slate-700 bg-slate-900/95 p-5 shadow-xl">
        <h3 className="text-base font-bold text-white">
          Verified Medication &amp; History Table
        </h3>
        <p className="mt-0.5 text-xs text-slate-300">
          Illegible or smudged fields are explicitly locked to{" "}
          <code className="rounded bg-slate-800 px-1 py-0.5 text-red-300">
            {UNVERIFIED_SENTINEL}
          </code>{" "}
          rather than guessed.
        </p>

        {assessment.medications.length === 0 ? (
          <p className="mt-3 text-sm text-slate-300">
            No medications detected in submitted artifacts.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-700">
            <table className="min-w-full divide-y divide-slate-700 text-left text-xs">
              <thead className="bg-slate-950 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                <tr>
                  <th scope="col" className="px-3.5 py-2.5">
                    Generic Name
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Detected Brand
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Dosage &amp; Freq
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Confidence
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Source Artifact
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-slate-900/70">
                {assessment.medications.map((med, idx) => {
                  const badge = getMedicationBadge(med);
                  return (
                    <tr key={`${med.name}-${idx}`} className="align-top">
                      <td className="px-3.5 py-3 font-medium text-slate-100">
                        {med.generic_name || (
                          <span className="text-slate-400 italic">Not identified</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 font-semibold text-white">
                        <span
                          className={
                            med.name === UNVERIFIED_SENTINEL ? "text-red-300" : ""
                          }
                        >
                          {med.name}
                        </span>
                        {med.ambiguity_notes && (
                          <p className="mt-1 text-[11px] font-normal text-amber-200">
                            {med.ambiguity_notes}
                          </p>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-slate-100">
                        <div
                          className={
                            med.dosage === UNVERIFIED_SENTINEL
                              ? "font-bold text-red-300"
                              : "font-medium"
                          }
                        >
                          {med.dosage}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {med.frequency}
                          {med.route ? ` (${med.route})` : ""}
                        </div>
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${badge.className}`}
                        >
                          {badge.label} ({Math.round(med.confidence_score * 100)}%)
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        {med.sources.map((src, sIdx) => (
                          <div key={sIdx} className="mb-1 last:mb-0">
                            <span className="inline-block rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                              {src.artifact_id}
                            </span>
                            <p className="mt-0.5 text-[11px] text-slate-300">
                              &ldquo;{src.excerpt_or_observation}&rdquo;
                            </p>
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Lab Findings Sub-Table when present */}
        {assessment.lab_findings.length > 0 && (
          <div className="mt-5">
            <h4 className="text-sm font-bold text-white">Extracted Lab Findings</h4>
            <div className="mt-2 overflow-x-auto rounded-xl border border-slate-700">
              <table className="min-w-full divide-y divide-slate-700 text-left text-xs">
                <thead className="bg-slate-950 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <tr>
                    <th scope="col" className="px-3.5 py-2">Test</th>
                    <th scope="col" className="px-3.5 py-2">Result</th>
                    <th scope="col" className="px-3.5 py-2">Reference</th>
                    <th scope="col" className="px-3.5 py-2">Clinical Significance</th>
                    <th scope="col" className="px-3.5 py-2">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {assessment.lab_findings.map((lab, idx) => (
                    <tr key={`${lab.test_name}-${idx}`}>
                      <td className="px-3.5 py-2.5 font-semibold text-white">
                        {lab.test_name}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 font-bold ${
                          lab.is_abnormal ? "text-red-300" : "text-emerald-300"
                        }`}
                      >
                        {lab.value} {lab.unit ?? ""}{" "}
                        {lab.is_abnormal ? "(ABNORMAL)" : ""}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-300">
                        {lab.reference_range ?? "—"}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-200">
                        {lab.clinical_significance ?? "—"}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-sky-300">
                        {lab.sources.map((s) => s.artifact_id).join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 4. Dynamic Follow-Up Assistant */}
      <div className="rounded-2xl border border-sky-500/50 bg-slate-900/95 p-5 shadow-xl">
        <h3 className="text-base font-bold text-white">
          Dynamic Follow-Up Assistant (En-Route Reassessment)
        </h3>
        <p className="mt-0.5 text-xs text-slate-300">
          Add evolving paramedic vitals or symptom updates to re-evaluate ESI urgency
          and SBAR handoff in context.
        </p>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {FOLLOW_UP_QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setFollowUpInput(chip)}
              disabled={isUpdating}
              className="rounded-full border border-slate-600 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              + {chip}
            </button>
          ))}
        </div>

        <form onSubmit={handleFollowUpSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="follow-up-input" className="sr-only">
            Follow-up vital or clinical update
          </label>
          <input
            id="follow-up-input"
            type="text"
            value={followUpInput}
            onChange={(e) => setFollowUpInput(e.target.value)}
            placeholder='e.g., "BP is 85/50 mmHg, patient increasingly drowsy"'
            disabled={isUpdating}
            className="flex-1 rounded-xl border border-slate-600 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-sky-400"
          />
          <button
            type="submit"
            disabled={isUpdating || followUpInput.trim().length === 0}
            className="rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isUpdating ? "Re-evaluating..." : "Update Triage"}
          </button>
        </form>
      </div>
    </section>
  );
}
