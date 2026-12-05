import assert from "node:assert/strict";
import test from "node:test";
import { enforceVerificationGuardrails } from "@/lib/geminiService";
import { generateQrMatrix } from "@/lib/qrSvg";
import {
  runOfflineDemoSimulation,
  SAMPLE_SCENARIOS,
} from "@/lib/sampleScenarios";
import { TRIAGE_RESPONSE_SCHEMA } from "@/lib/schema";
import { UNVERIFIED_SENTINEL, type SourceReference } from "@/types/triage";

function assertValidSources(sources: SourceReference[], context: string) {
  assert.ok(
    Array.isArray(sources) && sources.length > 0,
    `${context}: expected at least one source reference`
  );
  for (const src of sources) {
    assert.ok(
      typeof src.artifact_id === "string" && src.artifact_id.trim().length > 0,
      `${context}: missing artifact_id`
    );
    assert.ok(
      typeof src.excerpt_or_observation === "string" &&
        src.excerpt_or_observation.trim().length > 0,
      `${context}: missing excerpt_or_observation`
    );
  }
}

test("Schema integrity, ESI range, SBAR completeness, and traceability across all 3 scenarios", () => {
  assert.equal(SAMPLE_SCENARIOS.length, 3);
  const schemaRequired = TRIAGE_RESPONSE_SCHEMA.required ?? [];

  for (const scenario of SAMPLE_SCENARIOS) {
    const result = runOfflineDemoSimulation({
      scenarioId: scenario.id,
      demoMode: true,
    });
    const { assessment } = result;

    // Every required root schema property must exist
    for (const key of schemaRequired) {
      assert.ok(
        key in assessment,
        `Scenario ${scenario.code} missing required schema field "${key}"`
      );
    }

    // Valid ESI range 1-5
    assert.ok(
      Number.isInteger(assessment.esi_level) &&
        assessment.esi_level >= 1 &&
        assessment.esi_level <= 5,
      `Scenario ${scenario.code} invalid ESI level: ${assessment.esi_level}`
    );

    // Non-empty SBAR + spoken radio script
    assert.ok(assessment.sbar_handoff.situation.trim().length > 10);
    assert.ok(assessment.sbar_handoff.background.trim().length > 10);
    assert.ok(assessment.sbar_handoff.assessment.trim().length > 10);
    assert.ok(assessment.sbar_handoff.recommendation.trim().length > 10);
    assert.ok(assessment.sbar_handoff.spoken_radio_script.trim().length > 20);

    // Source traceability on every clinical array
    assessment.critical_red_flags.forEach((flag, i) =>
      assertValidSources(flag.sources, `Scenario ${scenario.code} flag[${i}]`)
    );
    assessment.contraindications_and_interactions.forEach((c, i) =>
      assertValidSources(c.sources, `Scenario ${scenario.code} conflict[${i}]`)
    );
    assessment.medications.forEach((m, i) =>
      assertValidSources(m.sources, `Scenario ${scenario.code} med[${i}]`)
    );
    assessment.lab_findings.forEach((l, i) =>
      assertValidSources(l.sources, `Scenario ${scenario.code} lab[${i}]`)
    );
    assessment.voice_translations.forEach((v, i) =>
      assertValidSources(v.sources, `Scenario ${scenario.code} voice[${i}]`)
    );
  }
});

test("Scenario A & C clinical safety expectations (Sildenafil conflict & Metformin MALA)", () => {
  const scenarioA = runOfflineDemoSimulation({
    scenarioId: "scenario-a-cardiac",
    demoMode: true,
  }).assessment;

  assert.equal(scenarioA.esi_level, 1);
  assert.ok(
    scenarioA.contraindications_and_interactions.some((c) =>
      c.interacting_agents.join(" ").toLowerCase().includes("sildenafil")
    ),
    "Scenario A must flag Sildenafil + Nitroglycerin conflict"
  );
  assert.ok(
    scenarioA.sbar_handoff.recommendation.toLowerCase().includes("cath lab"),
    "Scenario A must recommend Cath Lab"
  );

  const scenarioC = runOfflineDemoSimulation({
    scenarioId: "scenario-c-dka-renal",
    demoMode: true,
  }).assessment;

  assert.equal(scenarioC.esi_level, 2);
  assert.ok(
    scenarioC.contraindications_and_interactions.some((c) =>
      c.risk_description.toLowerCase().includes("lactic acidosis")
    ),
    "Scenario C must flag Metformin lactic acidosis risk"
  );
  assert.ok(
    scenarioC.lab_findings.some(
      (l) => l.test_name.includes("Creatinine") && l.value === "2.9" && l.is_abnormal
    )
  );
});

test("Zero-hallucination guardrail marks smudged Rx as UNVERIFIED / ILLEGIBLE with confidence_score < 0.5 and NEEDS_HUMAN_REVIEW", () => {
  const scenarioB = runOfflineDemoSimulation({
    scenarioId: "scenario-b-pediatric-guardrail",
    demoMode: true,
  }).assessment;

  assert.equal(scenarioB.review_status, "NEEDS_HUMAN_REVIEW");
  assert.ok(
    scenarioB.verification_gaps.some((gap) => gap.includes("NEEDS_HUMAN_REVIEW")),
    "Scenario B verification_gaps must flag NEEDS_HUMAN_REVIEW"
  );

  const illegibleMed = scenarioB.medications.find(
    (m) => m.status === UNVERIFIED_SENTINEL
  );
  assert.ok(illegibleMed, "Expected at least one UNVERIFIED / ILLEGIBLE medication");
  assert.ok(
    illegibleMed.status.includes("ILLEGIBLE"),
    "Smudged medication status must indicate ILLEGIBLE"
  );
  assert.equal(illegibleMed.name, UNVERIFIED_SENTINEL);
  assert.equal(illegibleMed.dosage, UNVERIFIED_SENTINEL);
  assert.ok(
    illegibleMed.confidence_score < 0.5,
    `Expected confidence_score < 0.5, got ${illegibleMed.confidence_score}`
  );

  // Direct guardrail clamping check: even if model outputs high confidence on sentinel, clamp < 0.5
  const tampered = structuredClone(scenarioB);
  tampered.review_status = "VERIFIED_FOR_HANDOFF";
  const med = tampered.medications.find((m) => m.status === UNVERIFIED_SENTINEL);
  assert.ok(med);
  med.confidence_score = 0.91;

  const enforced = enforceVerificationGuardrails(tampered);
  assert.equal(enforced.review_status, "NEEDS_HUMAN_REVIEW");
  const enforcedMed = enforced.medications.find(
    (m) => m.status === UNVERIFIED_SENTINEL
  );
  assert.ok(enforcedMed && enforcedMed.confidence_score < 0.5);
});

test("PII redaction strips personal identifiers while preserving clinical flags and vitals", () => {
  const redactedA = runOfflineDemoSimulation({
    scenarioId: "scenario-a-cardiac",
    demoMode: true,
    redactPII: true,
  }).assessment;

  const serializedA = JSON.stringify(redactedA);
  assert.equal(serializedA.includes("Rajesh Sharma"), false);
  assert.equal(serializedA.includes("98301-44210"), false);
  assert.ok(serializedA.includes("[REDACTED"));
  assert.ok(serializedA.includes("Sildenafil"));
  assert.ok(serializedA.includes("88/56"));

  const redactedC = runOfflineDemoSimulation({
    scenarioId: "scenario-c-dka-renal",
    demoMode: true,
    redactPII: true,
  }).assessment;

  const serializedC = JSON.stringify(redactedC);
  assert.equal(serializedC.includes("Ananya Chatterjee"), false);
  assert.equal(serializedC.includes("98310-77122"), false);
  assert.ok(serializedC.includes("Metformin"));
  assert.ok(serializedC.includes("2.9"));
});

test("Dynamic follow-up update escalates ESI when shock/unresponsive vitals appear & QR generates cleanly", () => {
  const updated = runOfflineDemoSimulation({
    scenarioId: "scenario-c-dka-renal",
    demoMode: true,
    bystanderNotes:
      'Maa khub durbol hoye geche.\n[FOLLOW-UP] BP is 78/45 mmHg, patient unresponsive',
  }).assessment;

  assert.equal(updated.esi_level, 1);
  assert.ok(updated.sbar_handoff.situation.includes("78/45"));

  const qr = generateQrMatrix(
    `MEDICIPHER|ESI:${updated.esi_level}|CC:${updated.chief_complaint}`
  );
  assert.ok(qr.size >= 21 && qr.size <= 53);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules[0]?.length, qr.size);
});
