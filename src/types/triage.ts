/**
 * Strict clinical TypeScript contracts for MediCipher ER Triage Assessment.
 * Aligned 1:1 with the Gemini structured output schema in `src/lib/schema.ts`.
 */

/** Emergency Severity Index (ESI) triage levels from 1 (Resuscitation) to 5 (Non-Urgent). */
export type EsiLevel = 1 | 2 | 3 | 4 | 5;

export type EsiLabel =
  | "Resuscitation"
  | "Emergent"
  | "Urgent"
  | "Less Urgent"
  | "Non-Urgent";

export type ArtifactType =
  | "prescription"
  | "pill_strip"
  | "lab_report"
  | "voice_note"
  | "clinical_photo"
  | "other";

export type SeverityLevel = "CRITICAL" | "HIGH" | "MODERATE" | "LOW";

export type VerificationStatus =
  | "VERIFIED"
  | "PARTIAL"
  | "UNVERIFIED / ILLEGIBLE";

/** Literal sentinel required by zero-hallucination guardrails when text/dosage cannot be safely read. */
export const UNVERIFIED_SENTINEL = "UNVERIFIED / ILLEGIBLE" as const;

/** Traceability pointer linking any clinical finding back to its exact multimodal input artifact. */
export interface SourceReference {
  /** Exact identifier of the input artifact (e.g., "rx_photo_1", "voice_bn_01"). */
  artifact_id: string;
  artifact_type: ArtifactType;
  /** Verbatim quote, visual region description, or translated phrase observed in the source. */
  excerpt_or_observation: string;
}

export interface CriticalRedFlag {
  flag: string;
  severity: SeverityLevel;
  clinical_rationale: string;
  immediate_action: string;
  sources: SourceReference[];
}

export interface ContraindicationAlert {
  interacting_agents: string[];
  risk_description: string;
  severity: SeverityLevel;
  recommended_precaution: string;
  sources: SourceReference[];
}

export interface VerifiedMedication {
  /** Drug name or "UNVERIFIED / ILLEGIBLE" if handwriting/label cannot be read safely. */
  name: string;
  generic_name: string | null;
  /** Numeric strength & unit (e.g., "500 mg") or "UNVERIFIED / ILLEGIBLE" if smudged/cropped. */
  dosage: string;
  /** Dosing schedule (e.g., "BD", "Once daily") or "UNVERIFIED / ILLEGIBLE" if unclear. */
  frequency: string;
  route: string | null;
  status: VerificationStatus;
  /** Confidence from 0.0 to 1.0. MUST be < 0.5 whenever status is "UNVERIFIED / ILLEGIBLE". */
  confidence_score: number;
  /** Specific reason for uncertainty (smudge, cursive ambiguity, glare, cropped blister). */
  ambiguity_notes: string | null;
  sources: SourceReference[];
}

export interface LabFinding {
  test_name: string;
  /** Measured value or "UNVERIFIED / ILLEGIBLE" if obscured. */
  value: string;
  unit: string | null;
  reference_range: string | null;
  is_abnormal: boolean;
  clinical_significance: string | null;
  status: VerificationStatus;
  confidence_score: number;
  sources: SourceReference[];
}

export interface VoiceNoteTranslation {
  /** Detected language(s), e.g., "Bengali", "Hindi", "English", "Mixed Hindi/English". */
  detected_language: string;
  /** Original verbatim or romanized snippet from the voice note or transcript. */
  original_snippet: string;
  /** Standardized clinical English translation. */
  clinical_english_translation: string;
  extracted_symptoms: string[];
  onset_and_duration: string | null;
  distress_or_context_cues: string | null;
  sources: SourceReference[];
}

export interface SbarHandoff {
  /** S: Patient presentation, ESI priority, and immediate chief complaint. */
  situation: string;
  /** B: Pertinent medications, abnormal labs, comorbidities, and translated history. */
  background: string;
  /** A: Synthesized clinical impression, red flags, and contraindication alerts. */
  assessment: string;
  /** R: Immediate ER actions, diagnostic orders, and human verification steps needed. */
  recommendation: string;
  /** Concise <= 45-second spoken radio script for paramedic-to-ER-charge-nurse handoff. */
  spoken_radio_script: string;
}

export type ReviewStatus = "NEEDS_HUMAN_REVIEW" | "VERIFIED_FOR_HANDOFF";

export interface TriageAssessment {
  esi_level: EsiLevel;
  esi_label: EsiLabel;
  esi_rationale: string;
  review_status: ReviewStatus;
  chief_complaint: string;
  patient_summary: string;
  critical_red_flags: CriticalRedFlag[];
  contraindications_and_interactions: ContraindicationAlert[];
  medications: VerifiedMedication[];
  lab_findings: LabFinding[];
  voice_translations: VoiceNoteTranslation[];
  sbar_handoff: SbarHandoff;
  /** Explicit checklist of illegible or missing clinical items requiring clinician confirmation. */
  verification_gaps: string[];
  overall_confidence_score: number;
}

export type AllowedImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export type AllowedAudioMimeType =
  | "audio/webm"
  | "audio/mp3"
  | "audio/mpeg"
  | "audio/wav"
  | "audio/x-wav";

export interface TriageImageInput {
  /** Optional caller-supplied identifier (defaults to `img_1`, `img_2`, ...). */
  artifact_id?: string;
  /** Document classification hint for clinical context. */
  artifact_type?: Extract<
    ArtifactType,
    "prescription" | "pill_strip" | "lab_report" | "clinical_photo" | "other"
  >;
  label?: string;
  mimeType: AllowedImageMimeType;
  /** Raw base64 string or `data:image/...;base64,...` data URI. */
  data: string;
}

export interface TriageAudioInput {
  artifact_id?: string;
  label?: string;
  mimeType: AllowedAudioMimeType;
  /** Raw base64 string or `data:audio/...;base64,...` data URI. */
  data: string;
}

/** Multimodal intake request accepted by `POST /api/triage` and `runTriagePipeline`. */
export interface TriagePipelineInput {
  images?: TriageImageInput[];
  audio?: TriageAudioInput;
  bystanderNotes?: string;
  vitals?: string;
  /** When true, strips patient name, phone, and exact address while keeping age/sex/vitals. */
  redactPII?: boolean;
  /** Optional preset scenario ID used when running offline demo simulation. */
  scenarioId?: string;
  /** When true, runs deterministic offline clinical simulation instead of calling Gemini. */
  demoMode?: boolean;
}

/** Manifest entry passed to prompt formatting after normalization. */
export interface TriageInputArtifact {
  artifact_id: string;
  artifact_type: ArtifactType;
  label: string;
  mime_type: string;
}

export interface TriageApiResponse {
  assessment: TriageAssessment;
  meta: {
    modelUsed: string;
    latencyMs: number;
    piiRedacted: boolean;
    artifactCount: number;
    mode: "live" | "offline_demo";
  };
}

export interface TriageApiErrorResponse {
  error: string;
  code: string;
  details?: string;
  setupHint?: string;
}
