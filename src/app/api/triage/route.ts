import { NextResponse } from "next/server";
import { GeminiConfigError } from "@/lib/env";
import {
  GeminiUpstreamError,
  runTriagePipeline,
  stripBase64DataUrl,
} from "@/lib/geminiService";
import { runOfflineDemoSimulation } from "@/lib/sampleScenarios";
import type {
  AllowedAudioMimeType,
  AllowedImageMimeType,
  TriageApiErrorResponse,
  TriageApiResponse,
  TriageAudioInput,
  TriageImageInput,
  TriagePipelineInput,
} from "@/types/triage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES = 16 * 1024 * 1024; // 16 MB JSON payload limit
const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB decoded per image
const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB decoded audio
const MAX_TOTAL_MEDIA_BYTES = 12 * 1024 * 1024; // 12 MB combined decoded media
const MAX_TEXT_CHARS = 10_000;

const ALLOWED_IMAGE_MIMES = new Set<AllowedImageMimeType>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ALLOWED_AUDIO_MIMES = new Set<AllowedAudioMimeType>([
  "audio/webm",
  "audio/mp3",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
]);

const ALLOWED_ARTIFACT_TYPES = new Set([
  "prescription",
  "pill_strip",
  "lab_report",
  "clinical_photo",
  "other",
]);

function jsonError(
  status: number,
  error: string,
  code: string,
  extra?: Pick<TriageApiErrorResponse, "details" | "setupHint">
): NextResponse<TriageApiErrorResponse> {
  return NextResponse.json(
    {
      error,
      code,
      ...(extra?.details ? { details: extra.details } : {}),
      ...(extra?.setupHint ? { setupHint: extra.setupHint } : {}),
    },
    { status }
  );
}

function estimateBase64DecodedBytes(rawData: string): number | null {
  const cleaned = stripBase64DataUrl(rawData);
  if (cleaned.length === 0 || cleaned.length % 4 !== 0) {
    return null;
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    return null;
  }
  const padding = cleaned.endsWith("==") ? 2 : cleaned.endsWith("=") ? 1 : 0;
  return Math.floor((cleaned.length * 3) / 4) - padding;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

type ValidationResult =
  | { ok: true; payload: TriagePipelineInput }
  | { ok: false; response: NextResponse<TriageApiErrorResponse> };

function validateTriagePayload(body: unknown): ValidationResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      ok: false,
      response: jsonError(
        400,
        "Request body must be a JSON object.",
        "INVALID_BODY"
      ),
    };
  }

  const raw = body as Record<string, unknown>;
  const imagesOut: TriageImageInput[] = [];
  let totalMediaBytes = 0;

  if (raw.images !== undefined) {
    if (!Array.isArray(raw.images)) {
      return {
        ok: false,
        response: jsonError(400, "`images` must be an array.", "INVALID_IMAGES"),
      };
    }
    if (raw.images.length > MAX_IMAGES) {
      return {
        ok: false,
        response: jsonError(
          400,
          `Too many images uploaded (${raw.images.length}). Maximum allowed is ${MAX_IMAGES}.`,
          "TOO_MANY_IMAGES"
        ),
      };
    }

    for (let i = 0; i < raw.images.length; i++) {
      const item = raw.images[i];
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return {
          ok: false,
          response: jsonError(
            400,
            `Image at index ${i} must be an object.`,
            "INVALID_IMAGE_ENTRY"
          ),
        };
      }

      const img = item as Record<string, unknown>;
      if (
        typeof img.mimeType !== "string" ||
        !ALLOWED_IMAGE_MIMES.has(img.mimeType as AllowedImageMimeType)
      ) {
        return {
          ok: false,
          response: jsonError(
            400,
            `Unsupported image mimeType at index ${i}. Allowed: image/jpeg, image/png, image/webp.`,
            "UNSUPPORTED_IMAGE_MIME"
          ),
        };
      }

      if (typeof img.data !== "string") {
        return {
          ok: false,
          response: jsonError(
            400,
            `Image at index ${i} must include base64 string \`data\`.`,
            "INVALID_IMAGE_DATA"
          ),
        };
      }

      const decodedBytes = estimateBase64DecodedBytes(img.data);
      if (decodedBytes === null || decodedBytes === 0) {
        return {
          ok: false,
          response: jsonError(
            400,
            `Image at index ${i} contains invalid or empty base64 data.`,
            "INVALID_BASE64"
          ),
        };
      }

      if (decodedBytes > MAX_IMAGE_BYTES) {
        return {
          ok: false,
          response: jsonError(
            400,
            `Image #${i + 1} is too large (${formatMb(decodedBytes)}). Maximum per image is ${formatMb(MAX_IMAGE_BYTES)}.`,
            "IMAGE_TOO_LARGE"
          ),
        };
      }

      totalMediaBytes += decodedBytes;

      const artifactType =
        typeof img.artifact_type === "string" &&
        ALLOWED_ARTIFACT_TYPES.has(img.artifact_type)
          ? (img.artifact_type as TriageImageInput["artifact_type"])
          : "prescription";

      imagesOut.push({
        artifact_id:
          typeof img.artifact_id === "string" ? img.artifact_id : undefined,
        artifact_type: artifactType,
        label: typeof img.label === "string" ? img.label : undefined,
        mimeType: img.mimeType as AllowedImageMimeType,
        data: img.data,
      });
    }
  }

  let audioOut: TriageAudioInput | undefined;
  if (raw.audio !== undefined && raw.audio !== null) {
    if (typeof raw.audio !== "object" || Array.isArray(raw.audio)) {
      return {
        ok: false,
        response: jsonError(400, "`audio` must be an object.", "INVALID_AUDIO"),
      };
    }

    const audio = raw.audio as Record<string, unknown>;
    if (
      typeof audio.mimeType !== "string" ||
      !ALLOWED_AUDIO_MIMES.has(audio.mimeType as AllowedAudioMimeType)
    ) {
      return {
        ok: false,
        response: jsonError(
          400,
          "Unsupported audio mimeType. Allowed: audio/webm, audio/mp3, audio/mpeg, audio/wav.",
          "UNSUPPORTED_AUDIO_MIME"
        ),
      };
    }

    if (typeof audio.data !== "string") {
      return {
        ok: false,
        response: jsonError(
          400,
          "`audio.data` must be a base64 string.",
          "INVALID_AUDIO_DATA"
        ),
      };
    }

    const audioBytes = estimateBase64DecodedBytes(audio.data);
    if (audioBytes === null || audioBytes === 0) {
      return {
        ok: false,
        response: jsonError(
          400,
          "Audio recording contains invalid or empty base64 data.",
          "INVALID_BASE64"
        ),
      };
    }

    if (audioBytes > MAX_AUDIO_BYTES) {
      return {
        ok: false,
        response: jsonError(
          400,
          `Audio recording is too large (${formatMb(audioBytes)}). Maximum allowed is ${formatMb(MAX_AUDIO_BYTES)}.`,
          "AUDIO_TOO_LARGE"
        ),
      };
    }

    totalMediaBytes += audioBytes;
    audioOut = {
      artifact_id:
        typeof audio.artifact_id === "string" ? audio.artifact_id : undefined,
      label: typeof audio.label === "string" ? audio.label : undefined,
      mimeType: audio.mimeType as AllowedAudioMimeType,
      data: audio.data,
    };
  }

  if (totalMediaBytes > MAX_TOTAL_MEDIA_BYTES) {
    return {
      ok: false,
      response: jsonError(
        400,
        `Combined media size (${formatMb(totalMediaBytes)}) exceeds the ${formatMb(MAX_TOTAL_MEDIA_BYTES)} limit. Remove or compress an attachment.`,
        "TOTAL_MEDIA_TOO_LARGE"
      ),
    };
  }

  let bystanderNotes: string | undefined;
  if (raw.bystanderNotes !== undefined) {
    if (typeof raw.bystanderNotes !== "string") {
      return {
        ok: false,
        response: jsonError(
          400,
          "`bystanderNotes` must be a string.",
          "INVALID_NOTES"
        ),
      };
    }
    if (raw.bystanderNotes.length > MAX_TEXT_CHARS) {
      return {
        ok: false,
        response: jsonError(
          400,
          `\`bystanderNotes\` exceeds ${MAX_TEXT_CHARS} characters.`,
          "NOTES_TOO_LARGE"
        ),
      };
    }
    bystanderNotes = raw.bystanderNotes.trim() || undefined;
  }

  let vitals: string | undefined;
  if (raw.vitals !== undefined) {
    if (typeof raw.vitals !== "string") {
      return {
        ok: false,
        response: jsonError(400, "`vitals` must be a string.", "INVALID_VITALS"),
      };
    }
    if (raw.vitals.length > MAX_TEXT_CHARS) {
      return {
        ok: false,
        response: jsonError(
          400,
          `\`vitals\` exceeds ${MAX_TEXT_CHARS} characters.`,
          "VITALS_TOO_LARGE"
        ),
      };
    }
    vitals = raw.vitals.trim() || undefined;
  }

  if (raw.redactPII !== undefined && typeof raw.redactPII !== "boolean") {
    return {
      ok: false,
      response: jsonError(
        400,
        "`redactPII` must be a boolean.",
        "INVALID_REDACT_FLAG"
      ),
    };
  }

  if (raw.demoMode !== undefined && typeof raw.demoMode !== "boolean") {
    return {
      ok: false,
      response: jsonError(
        400,
        "`demoMode` must be a boolean.",
        "INVALID_DEMO_FLAG"
      ),
    };
  }

  let scenarioId: string | undefined;
  if (raw.scenarioId !== undefined) {
    if (typeof raw.scenarioId !== "string") {
      return {
        ok: false,
        response: jsonError(
          400,
          "`scenarioId` must be a string.",
          "INVALID_SCENARIO_ID"
        ),
      };
    }
    scenarioId = raw.scenarioId.trim() || undefined;
  }

  const demoMode = raw.demoMode === true;

  if (
    imagesOut.length === 0 &&
    !audioOut &&
    !bystanderNotes &&
    !vitals &&
    !(demoMode && scenarioId)
  ) {
    return {
      ok: false,
      response: jsonError(
        400,
        "At least one clinical input is required (medical image, audio voice note, vitals, or bystander notes).",
        "EMPTY_TRIAGE_INPUT"
      ),
    };
  }

  return {
    ok: true,
    payload: {
      images: imagesOut,
      audio: audioOut,
      bystanderNotes,
      vitals,
      redactPII: raw.redactPII === true,
      scenarioId,
      demoMode,
    },
  };
}

export async function POST(
  request: Request
): Promise<NextResponse<TriageApiResponse | TriageApiErrorResponse>> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      return jsonError(
        400,
        `Request payload too large (${formatMb(contentLength)}). Maximum request size is ${formatMb(MAX_REQUEST_BYTES)}.`,
        "PAYLOAD_TOO_LARGE"
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonError(
      400,
      "Content-Type must be application/json.",
      "INVALID_CONTENT_TYPE"
    );
  }

  let rawBodyText: string;
  try {
    rawBodyText = await request.text();
  } catch {
    return jsonError(400, "Failed to read request body.", "BODY_READ_ERROR");
  }

  const rawBodyBytes = Buffer.byteLength(rawBodyText, "utf8");
  if (rawBodyBytes > MAX_REQUEST_BYTES) {
    return jsonError(
      400,
      `Request payload too large (${formatMb(rawBodyBytes)}). Maximum request size is ${formatMb(MAX_REQUEST_BYTES)}.`,
      "PAYLOAD_TOO_LARGE"
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBodyText);
  } catch {
    return jsonError(400, "Request body is not valid JSON.", "INVALID_JSON");
  }

  const validation = validateTriagePayload(parsedBody);
  if (!validation.ok) {
    return validation.response;
  }

  const forceDemoMode =
    process.env.DEMO_MODE?.trim().toLowerCase() === "true" ||
    validation.payload.demoMode === true;

  try {
    const result = forceDemoMode
      ? runOfflineDemoSimulation(validation.payload)
      : await runTriagePipeline(validation.payload);

    return NextResponse.json(
      {
        assessment: result.assessment,
        meta: {
          modelUsed: result.modelUsed,
          latencyMs: result.latencyMs,
          piiRedacted: result.piiRedacted,
          artifactCount: result.artifactCount,
          mode: result.mode,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof GeminiConfigError) {
      return jsonError(503, error.message, error.code, {
        setupHint:
          "Create `.env.local` in the project root with `GEMINI_API_KEY=your_google_ai_studio_key_here` (see `.env.example`) and restart the server.",
      });
    }

    if (error instanceof GeminiUpstreamError) {
      return jsonError(error.status, error.message, error.code);
    }

    const message =
      error instanceof Error ? error.message : "Unexpected server error.";
    return jsonError(500, "Failed to process triage request.", "INTERNAL_ERROR", {
      details: message,
    });
  }
}
