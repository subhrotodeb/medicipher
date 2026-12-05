"use client";

import { useMemo, useState } from "react";
import { generateQrMatrix } from "@/lib/qrSvg";
import type { TriageAssessment } from "@/types/triage";

interface EmergencyQRProps {
  assessment: TriageAssessment;
  piiRedacted: boolean;
}

function buildCompactQrPayload(assessment: TriageAssessment): string {
  const redFlags = assessment.critical_red_flags
    .slice(0, 2)
    .map((f) => f.flag)
    .join("; ");

  return [
    `MEDICIPHER|ESI:${assessment.esi_level}|${assessment.review_status}`,
    `CC:${assessment.chief_complaint}`,
    redFlags ? `FLAGS:${redFlags}` : null,
    `SBAR:${assessment.sbar_handoff.situation} -> ${assessment.sbar_handoff.recommendation}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function formatFullSbarClipboardText(assessment: TriageAssessment): string {
  const redFlags =
    assessment.critical_red_flags.length > 0
      ? assessment.critical_red_flags.map((f) => `- [${f.severity}] ${f.flag}`).join("\n")
      : "- None identified";

  return [
    `MEDICIPHER ER TRIAGE HANDOFF — ESI LEVEL ${assessment.esi_level} (${assessment.esi_label.toUpperCase()})`,
    `Review Status: ${assessment.review_status}`,
    `Chief Complaint: ${assessment.chief_complaint}`,
    "",
    "CRITICAL RED FLAGS:",
    redFlags,
    "",
    `S (Situation): ${assessment.sbar_handoff.situation}`,
    `B (Background): ${assessment.sbar_handoff.background}`,
    `A (Assessment): ${assessment.sbar_handoff.assessment}`,
    `R (Recommendation): ${assessment.sbar_handoff.recommendation}`,
    "",
    `RADIO SCRIPT: "${assessment.sbar_handoff.spoken_radio_script}"`,
  ].join("\n");
}

export function EmergencyQR({ assessment, piiRedacted }: EmergencyQRProps) {
  const [copied, setCopied] = useState(false);

  const compactPayload = useMemo(
    () => buildCompactQrPayload(assessment),
    [assessment]
  );

  const qr = useMemo(() => generateQrMatrix(compactPayload), [compactPayload]);

  async function handleCopySbar() {
    const fullText = formatFullSbarClipboardText(assessment);
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  const quietZone = 3;
  const viewSize = qr.size + quietZone * 2;

  return (
    <section
      aria-label="ER Handoff SBAR and Scannable QR Card"
      className="flex flex-col gap-4 rounded-2xl border border-slate-700 bg-slate-900/95 p-5 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">
            ER SBAR Handoff &amp; Scannable QR Card
          </h3>
          <p className="text-xs text-slate-300">
            Instant paramedic-to-charge-nurse radio script and offline QR transfer
            {piiRedacted ? " (PII Redacted)" : ""}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleCopySbar()}
          className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
        >
          {copied ? "Copied SBAR!" : "Copy SBAR for ER Doctor"}
        </button>
      </div>

      <div aria-live="polite" className="sr-only">
        {copied ? "SBAR handoff copied to clipboard." : ""}
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* Scannable SVG QR Code */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-700 bg-slate-950 p-4 md:col-span-4">
          <div className="rounded-xl bg-white p-3 shadow-inner">
            <svg
              role="img"
              aria-label="Scannable QR code containing compact SBAR handoff and critical red flags"
              viewBox={`0 0 ${viewSize} ${viewSize}`}
              className="h-44 w-44"
              shapeRendering="crispEdges"
            >
              <rect width={viewSize} height={viewSize} fill="#ffffff" />
              {qr.modules.map((row, r) =>
                row.map((isDark, c) =>
                  isDark ? (
                    <rect
                      key={`${r}-${c}`}
                      x={c + quietZone}
                      y={r + quietZone}
                      width={1}
                      height={1}
                      fill="#0f172a"
                    />
                  ) : null
                )
              )}
            </svg>
          </div>
          <p className="mt-2.5 text-center text-[11px] font-medium text-slate-300">
            Scan at ER Triage Desk ({qr.byteLength} bytes
            {qr.truncated ? ", compact summary" : ""})
          </p>
        </div>

        {/* Structured SBAR Card */}
        <div className="flex flex-col gap-2.5 md:col-span-8">
          <dl className="grid grid-cols-1 gap-2 text-xs">
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2">
              <dt className="font-bold uppercase tracking-wider text-sky-300">
                S — Situation
              </dt>
              <dd className="mt-0.5 text-slate-100">
                {assessment.sbar_handoff.situation}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2">
              <dt className="font-bold uppercase tracking-wider text-sky-300">
                B — Background
              </dt>
              <dd className="mt-0.5 text-slate-100">
                {assessment.sbar_handoff.background}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2">
              <dt className="font-bold uppercase tracking-wider text-sky-300">
                A — Assessment
              </dt>
              <dd className="mt-0.5 text-slate-100">
                {assessment.sbar_handoff.assessment}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2">
              <dt className="font-bold uppercase tracking-wider text-sky-300">
                R — Recommendation
              </dt>
              <dd className="mt-0.5 text-slate-100">
                {assessment.sbar_handoff.recommendation}
              </dd>
            </div>
          </dl>

          <div className="rounded-xl border border-indigo-500/50 bg-indigo-950/40 px-3.5 py-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-200">
              30-Second Paramedic Radio Script
            </span>
            <p className="mt-1 text-xs italic leading-relaxed text-indigo-50">
              &ldquo;{assessment.sbar_handoff.spoken_radio_script}&rdquo;
            </p>
          </div>
        </div>
      </div>

      {/* Medical Safety Disclaimer */}
      <p
        role="note"
        className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-300"
      >
        <strong className="text-slate-100">Medical Safety Disclaimer:</strong>{" "}
        MediCipher is a clinical decision-support and structured triage communication
        aid—not an autonomous diagnostic or prescribing system. Attending ER physicians,
        nurses, and pharmacists must verify all medications, allergies, dosages, and any{" "}
        <code className="text-red-300">UNVERIFIED / ILLEGIBLE</code> items against the
        patient and physical source artifacts before clinical intervention.
      </p>
    </section>
  );
}
