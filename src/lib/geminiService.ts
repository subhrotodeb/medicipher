import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import { getServerGeminiConfig } from "@/lib/env";
import { buildTriageUserPrompt, MEDICIPHER_SYSTEM_PROMPT } from "@/lib/prompts";
import { TRIAGE_RESPONSE_SCHEMA } from "@/lib/schema";
import {
  UNVERIFIED_SENTINEL,
  type TriageAssessment,
  type TriageInputArtifact,
  type TriagePipelineInput,
} from "@/types/triage";

export interface TriageServiceResult {
  assessment: TriageAssessment;
  modelUsed: string;
  latencyMs: number;
  piiRedacted: boolean;
  artifactCount: number;
  mode: "live" | "offline_demo";
}

export class GeminiUpstreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = "GEMINI_UPSTREAM_ERROR") {
    super(message);
    this.name = "GeminiUpstreamError";
    this.status = status;
    this.code = code;
  }
}

/** Strips optional `data:<mime>;base64,` prefix and whitespace from base64 strings. */
export function stripBase64DataUrl(input: string): string {
  const trimmed = input.trim();
  const commaIdx = trimmed.indexOf(",");
  if (trimmed.startsWith("data:") && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, "");
  }
  return trimmed.replace(/\s+/g, "");
}

function normalizeAudioMimeType(mimeType: string): string {
  if (mimeType === "audio/x-wav") {
    return "audio/wav";
  }
  return mimeType;
}

function shouldFallbackModel(error: unknown): boolean {
  if (error instanceof ApiError) {
    // Do not retry other models on authentication/permission failures.
    if (error.status === 401 || error.status === 403) {
      return false;
    }
    // Fallback on unavailable model (404/400), rate limits (429), or transient 5xx.
    return (
      error.status === 400 ||
      error.status === 404 ||
      error.status === 429 ||
      error.status >= 500
    );
  }
  return true;
}

function buildMultimodalPayload(input: TriagePipelineInput): {
  parts: Part[];
  artifactCount: number;
} {
  const manifest: TriageInputArtifact[] = [];
  const mediaParts: Part[] = [];

  const images = input.images ?? [];
  images.forEach((img, index) => {
    const artifactId = img.artifact_id?.trim() || `image_${index + 1}`;
    const artifactType = img.artifact_type ?? "prescription";
    const label = img.label?.trim() || `Uploaded ${artifactType} #${index + 1}`;

    manifest.push({
      artifact_id: artifactId,
      artifact_type: artifactType,
      label,
      mime_type: img.mimeType,
    });

    mediaParts.push({
      text: `[Artifact artifact_id="${artifactId}" artifact_type="${artifactType}" label="${label}"]`,
    });
    mediaParts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: stripBase64DataUrl(img.data),
      },
    });
  });

  if (input.audio) {
    const artifactId = input.audio.artifact_id?.trim() || "voice_note_1";
    const label = input.audio.label?.trim() || "Patient/Bystander Voice Note";
    const mimeType = normalizeAudioMimeType(input.audio.mimeType);

    manifest.push({
      artifact_id: artifactId,
      artifact_type: "voice_note",
      label,
      mime_type: mimeType,
    });

    mediaParts.push({
      text: `[Artifact artifact_id="${artifactId}" artifact_type="voice_note" label="${label}"]`,
    });
    mediaParts.push({
      inlineData: {
        mimeType,
        data: stripBase64DataUrl(input.audio.data),
      },
    });
  }

  if (input.vitals?.trim()) {
    manifest.push({
      artifact_id: "recorded_vitals",
      artifact_type: "other",
      label: "EMS / Intake Vitals",
      mime_type: "text/plain",
    });
  }

  if (input.bystanderNotes?.trim()) {
    manifest.push({
      artifact_id: "bystander_notes",
      artifact_type: "other",
      label: "Bystander / EMS Text Notes",
      mime_type: "text/plain",
    });
  }

  const promptPart: Part = {
    text: buildTriageUserPrompt(manifest, {
      bystanderNotes: input.bystanderNotes,
      vitals: input.vitals,
      redactPII: input.redactPII,
    }),
  };

  return {
    parts: [promptPart, ...mediaParts],
    artifactCount: manifest.length,
  };
}

function parseTriageJson(rawText: string | undefined): TriageAssessment {
  if (!rawText || rawText.trim().length === 0) {
    throw new GeminiUpstreamError(
      "Gemini returned an empty response payload.",
      502,
      "EMPTY_MODEL_RESPONSE"
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new GeminiUpstreamError(
      "Gemini response was not valid JSON.",
      502,
      "INVALID_MODEL_JSON"
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as TriageAssessment).esi_level !== "number" ||
    typeof (parsed as TriageAssessment).sbar_handoff !== "object"
  ) {
    throw new GeminiUpstreamError(
      "Gemini JSON response did not match expected TriageAssessment structure.",
      502,
      "SCHEMA_MISMATCH"
    );
  }

  return parsed as TriageAssessment;
}

/** Ensures unverified/illegible fields strictly obey confidence_score < 0.5 and review_status. */
export function enforceVerificationGuardrails(
  assessment: TriageAssessment
): TriageAssessment {
  let requiresReview = (assessment.verification_gaps ?? []).length > 0;

  const medications = (assessment.medications ?? []).map((med) => {
    const hasSentinel =
      med.status === UNVERIFIED_SENTINEL ||
      med.name === UNVERIFIED_SENTINEL ||
      med.dosage === UNVERIFIED_SENTINEL ||
      med.frequency === UNVERIFIED_SENTINEL;

    if (hasSentinel || med.confidence_score < 0.5) {
      requiresReview = true;
    }

    if (hasSentinel && med.confidence_score >= 0.5) {
      return {
        ...med,
        status: UNVERIFIED_SENTINEL,
        confidence_score: 0.45,
      };
    }
    return med;
  });

  const labs = assessment.lab_findings ?? [];
  for (const lab of labs) {
    if (
      lab.status === UNVERIFIED_SENTINEL ||
      lab.value === UNVERIFIED_SENTINEL ||
      lab.confidence_score < 0.5
    ) {
      requiresReview = true;
    }
  }

  return {
    ...assessment,
    review_status: requiresReview
      ? "NEEDS_HUMAN_REVIEW"
      : assessment.review_status || "VERIFIED_FOR_HANDOFF",
    medications,
  };
}

function collectDetectedNames(node: unknown, names: Set<string>) {
  if (typeof node === "string") {
    const labelRegex =
      /\b(?:Patient Name|Patient|Name)\s*:\s*([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){0,3})/g;
    for (const match of node.matchAll(labelRegex)) {
      const candidate = match[1]?.trim();
      if (candidate && candidate.length >= 3) {
        names.add(candidate);
      }
    }

    const ageSexParenRegex =
      /\b\d{1,3}\s*(?:M|F|male|female)\s*\(([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})+)\)/gi;
    for (const match of node.matchAll(ageSexParenRegex)) {
      const candidate = match[1]?.trim();
      if (candidate && candidate.length >= 3) {
        names.add(candidate);
      }
    }
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) collectDetectedNames(item, names);
    return;
  }

  if (node !== null && typeof node === "object") {
    for (const val of Object.values(node)) collectDetectedNames(val, names);
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redactPiiString(value: string, detectedNames: Set<string>): string {
  let out = value
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[REDACTED_EMAIL]"
    )
    .replace(
      /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)\d{3,5}[\s-]?\d{4}\b/g,
      "[REDACTED_PHONE]"
    )
    .replace(
      /\b(Patient Name|Patient|Name|Address|Residential Address|Home Address|Phone|Ph|Mobile|Tel|Contact)\s*:\s*[^;\n,|)]+/gi,
      (_match, label: string) => `${label}: [REDACTED]`
    )
    .replace(
      /(\b\d{1,3}\s*(?:M|F|male|female)\s*)\(([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})+)\)/gi,
      "$1([REDACTED])"
    );

  for (const name of detectedNames) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, "g"), "[REDACTED]");
  }

  return out;
}

function redactPiiNode<T>(node: T, detectedNames: Set<string>): T {
  if (typeof node === "string") {
    return redactPiiString(node, detectedNames) as T;
  }
  if (Array.isArray(node)) {
    return node.map((item) => redactPiiNode(item, detectedNames)) as T;
  }
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(node)) {
      out[key] = redactPiiNode(val, detectedNames);
    }
    return out as T;
  }
  return node;
}

export function redactPiiDeep<T>(node: T): T {
  const detectedNames = new Set<string>();
  collectDetectedNames(node, detectedNames);
  return redactPiiNode(node, detectedNames);
}

/**
 * Executes multimodal ER triage extraction via `@google/genai` with model fallback,
 * deterministic low-temperature structured JSON output, and optional PII redaction.
 */
export async function runTriagePipeline(
  input: TriagePipelineInput
): Promise<TriageServiceResult> {
  const startedAt = performance.now();
  const { apiKey, modelChain } = getServerGeminiConfig();
  const ai = new GoogleGenAI({ apiKey });

  const { parts, artifactCount } = buildMultimodalPayload(input);
  let lastError: unknown;

  for (const model of modelChain) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: MEDICIPHER_SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseSchema: TRIAGE_RESPONSE_SCHEMA,
          temperature: 0.1,
        },
      });

      let assessment = parseTriageJson(response.text);
      assessment = enforceVerificationGuardrails(assessment);

      if (input.redactPII) {
        assessment = redactPiiDeep(assessment);
      }

      const latencyMs = Math.round(performance.now() - startedAt);

      return {
        assessment,
        modelUsed: model,
        latencyMs,
        piiRedacted: Boolean(input.redactPII),
        artifactCount,
        mode: "live",
      };
    } catch (error) {
      lastError = error;

      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        throw new GeminiUpstreamError(
          "Gemini API authentication failed. Verify GEMINI_API_KEY on the server.",
          502,
          "GEMINI_AUTH_FAILED"
        );
      }

      if (!shouldFallbackModel(error)) {
        break;
      }
    }
  }

  if (lastError instanceof GeminiUpstreamError) {
    throw lastError;
  }

  const message =
    lastError instanceof Error
      ? lastError.message
      : "Unknown error while calling Gemini.";

  throw new GeminiUpstreamError(
    `All configured Gemini models failed (${modelChain.join(", ")}): ${message}`,
    502,
    "GEMINI_ALL_MODELS_FAILED"
  );
}
