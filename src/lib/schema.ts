import { Type, type Schema } from "@google/genai";
import { UNVERIFIED_SENTINEL } from "@/types/triage";

const severitySchema: Schema = {
  type: Type.STRING,
  format: "enum",
  enum: ["CRITICAL", "HIGH", "MODERATE", "LOW"],
  description: "Clinical severity level of the finding or alert.",
};

const verificationStatusSchema: Schema = {
  type: Type.STRING,
  format: "enum",
  enum: ["VERIFIED", "PARTIAL", UNVERIFIED_SENTINEL],
  description: `Verification certainty. Use "${UNVERIFIED_SENTINEL}" whenever handwriting, label, or dosage is smudged, cropped, or ambiguous.`,
};

const sourceReferenceSchema: Schema = {
  type: Type.OBJECT,
  description: "Exact pointer to the input artifact supporting this clinical claim.",
  properties: {
    artifact_id: {
      type: Type.STRING,
      description: "Exact artifact_id from the input artifact manifest.",
    },
    artifact_type: {
      type: Type.STRING,
      format: "enum",
      enum: [
        "prescription",
        "pill_strip",
        "lab_report",
        "voice_note",
        "clinical_photo",
        "other",
      ],
    },
    excerpt_or_observation: {
      type: Type.STRING,
      description:
        "Exact quote, visual region finding, or translated phrase observed in the artifact.",
    },
  },
  required: ["artifact_id", "artifact_type", "excerpt_or_observation"],
};

const sourcesArraySchema: Schema = {
  type: Type.ARRAY,
  description: "One or more source artifacts proving this observation.",
  items: sourceReferenceSchema,
};

const criticalRedFlagSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    flag: { type: Type.STRING },
    severity: severitySchema,
    clinical_rationale: { type: Type.STRING },
    immediate_action: { type: Type.STRING },
    sources: sourcesArraySchema,
  },
  required: [
    "flag",
    "severity",
    "clinical_rationale",
    "immediate_action",
    "sources",
  ],
};

const contraindicationAlertSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    interacting_agents: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Medications, lab abnormalities, or reported symptoms involved in the interaction or contraindication.",
    },
    risk_description: { type: Type.STRING },
    severity: severitySchema,
    recommended_precaution: { type: Type.STRING },
    sources: sourcesArraySchema,
  },
  required: [
    "interacting_agents",
    "risk_description",
    "severity",
    "recommended_precaution",
    "sources",
  ],
};

const verifiedMedicationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    name: {
      type: Type.STRING,
      description: `Verified medication name, or "${UNVERIFIED_SENTINEL}" if illegible.`,
    },
    generic_name: {
      type: Type.STRING,
      nullable: true,
    },
    dosage: {
      type: Type.STRING,
      description: `Strength and unit (e.g., "500 mg"), or "${UNVERIFIED_SENTINEL}" if smudged or cropped.`,
    },
    frequency: {
      type: Type.STRING,
      description: `Dosing schedule, or "${UNVERIFIED_SENTINEL}" if unclear.`,
    },
    route: {
      type: Type.STRING,
      nullable: true,
    },
    status: verificationStatusSchema,
    confidence_score: {
      type: Type.NUMBER,
      minimum: 0,
      maximum: 1,
      description: `Confidence score from 0.0 to 1.0. Must be strictly < 0.5 when status is "${UNVERIFIED_SENTINEL}".`,
    },
    ambiguity_notes: {
      type: Type.STRING,
      nullable: true,
      description:
        "Explanation of smudging, cursive ambiguity, glare, or cropped blister packaging.",
    },
    sources: sourcesArraySchema,
  },
  required: [
    "name",
    "generic_name",
    "dosage",
    "frequency",
    "route",
    "status",
    "confidence_score",
    "ambiguity_notes",
    "sources",
  ],
};

const labFindingSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    test_name: { type: Type.STRING },
    value: {
      type: Type.STRING,
      description: `Observed lab value, or "${UNVERIFIED_SENTINEL}" if unreadable.`,
    },
    unit: { type: Type.STRING, nullable: true },
    reference_range: { type: Type.STRING, nullable: true },
    is_abnormal: { type: Type.BOOLEAN },
    clinical_significance: { type: Type.STRING, nullable: true },
    status: verificationStatusSchema,
    confidence_score: {
      type: Type.NUMBER,
      minimum: 0,
      maximum: 1,
    },
    sources: sourcesArraySchema,
  },
  required: [
    "test_name",
    "value",
    "unit",
    "reference_range",
    "is_abnormal",
    "clinical_significance",
    "status",
    "confidence_score",
    "sources",
  ],
};

const voiceNoteTranslationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    detected_language: {
      type: Type.STRING,
      description:
        'Detected spoken or written language(s), e.g., "Bengali", "Hindi", "English", "Mixed Hindi/English".',
    },
    original_snippet: { type: Type.STRING },
    clinical_english_translation: { type: Type.STRING },
    extracted_symptoms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    onset_and_duration: { type: Type.STRING, nullable: true },
    distress_or_context_cues: { type: Type.STRING, nullable: true },
    sources: sourcesArraySchema,
  },
  required: [
    "detected_language",
    "original_snippet",
    "clinical_english_translation",
    "extracted_symptoms",
    "onset_and_duration",
    "distress_or_context_cues",
    "sources",
  ],
};

const sbarHandoffSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    situation: { type: Type.STRING },
    background: { type: Type.STRING },
    assessment: { type: Type.STRING },
    recommendation: { type: Type.STRING },
    spoken_radio_script: {
      type: Type.STRING,
      description:
        "Concise <= 45-second paramedic-to-ER-charge-nurse verbal handoff script.",
    },
  },
  required: [
    "situation",
    "background",
    "assessment",
    "recommendation",
    "spoken_radio_script",
  ],
};

/**
 * Gemini structured output schema matching `TriageAssessment` in `src/types/triage.ts`.
 */
export const TRIAGE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  description:
    "Verified Emergency Room triage assessment synthesized from multimodal artifacts.",
  properties: {
    esi_level: {
      type: Type.INTEGER,
      minimum: 1,
      maximum: 5,
      description: "Emergency Severity Index level (1 = Resuscitation, 5 = Non-Urgent).",
    },
    esi_label: {
      type: Type.STRING,
      format: "enum",
      enum: ["Resuscitation", "Emergent", "Urgent", "Less Urgent", "Non-Urgent"],
    },
    esi_rationale: { type: Type.STRING },
    review_status: {
      type: Type.STRING,
      format: "enum",
      enum: ["NEEDS_HUMAN_REVIEW", "VERIFIED_FOR_HANDOFF"],
      description:
        'Must be "NEEDS_HUMAN_REVIEW" if any medication/lab is unverified/illegible, confidence_score < 0.5, or verification_gaps is non-empty.',
    },
    chief_complaint: { type: Type.STRING },
    patient_summary: { type: Type.STRING },
    critical_red_flags: {
      type: Type.ARRAY,
      items: criticalRedFlagSchema,
    },
    contraindications_and_interactions: {
      type: Type.ARRAY,
      items: contraindicationAlertSchema,
    },
    medications: {
      type: Type.ARRAY,
      items: verifiedMedicationSchema,
    },
    lab_findings: {
      type: Type.ARRAY,
      items: labFindingSchema,
    },
    voice_translations: {
      type: Type.ARRAY,
      items: voiceNoteTranslationSchema,
    },
    sbar_handoff: sbarHandoffSchema,
    verification_gaps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Checklist of illegible, smudged, or missing items needing clinician verification.",
    },
    overall_confidence_score: {
      type: Type.NUMBER,
      minimum: 0,
      maximum: 1,
    },
  },
  required: [
    "esi_level",
    "esi_label",
    "esi_rationale",
    "review_status",
    "chief_complaint",
    "patient_summary",
    "critical_red_flags",
    "contraindications_and_interactions",
    "medications",
    "lab_findings",
    "voice_translations",
    "sbar_handoff",
    "verification_gaps",
    "overall_confidence_score",
  ],
  propertyOrdering: [
    "esi_level",
    "esi_label",
    "esi_rationale",
    "review_status",
    "chief_complaint",
    "patient_summary",
    "critical_red_flags",
    "contraindications_and_interactions",
    "medications",
    "lab_findings",
    "voice_translations",
    "sbar_handoff",
    "verification_gaps",
    "overall_confidence_score",
  ],
};
