import {
  enforceVerificationGuardrails,
  redactPiiDeep,
  type TriageServiceResult,
} from "@/lib/geminiService";
import {
  UNVERIFIED_SENTINEL,
  type AllowedImageMimeType,
  type ArtifactType,
  type TriageAssessment,
  type TriagePipelineInput,
} from "@/types/triage";

export interface SampleArtifactPreview {
  artifact_id: string;
  artifact_type: Exclude<ArtifactType, "voice_note">;
  label: string;
  mimeType: AllowedImageMimeType;
  /** Lightweight inline SVG data URI for instant UI preview & client-side Canvas PNG rasterization. */
  svgDataUri: string;
}

export interface SampleScenario {
  id: string;
  code: "A" | "B" | "C";
  title: string;
  subtitle: string;
  badge: string;
  expectedOutcomeSummary: string;
  images: SampleArtifactPreview[];
  bystanderNotes: string;
  vitals: string;
  voiceTranscriptLabel: string;
  offlineAssessment: TriageAssessment;
}

function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/**
 * Browser-only lightweight SVG -> PNG rasterizer via HTML5 Canvas.
 * Ensures live Gemini Vision calls receive real `image/png` pixels with zero binary repo bloat.
 */
export async function rasterizeSvgToPngDataUrl(
  svgDataUri: string,
  width = 720,
  height = 480
): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("rasterizeSvgToPngDataUrl can only run in a browser environment.");
  }

  const image = new Image();
  image.crossOrigin = "anonymous";

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Failed to load SVG for Canvas rasterization."));
    image.src = svgDataUri;
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

/* -------------------------------------------------------------------------- */
/*  Lightweight Programmatic Medical Artifact SVGs (< 2 KB each)              */
/* -------------------------------------------------------------------------- */

const SCENARIO_A_RX_SVG = encodeSvgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480">
  <rect width="720" height="480" fill="#fbf8ef"/>
  <rect x="20" y="20" width="680" height="440" fill="none" stroke="#cbd5e1" stroke-width="2"/>
  <path d="M20 110 H700" stroke="#94a3b8" stroke-width="1.5"/>
  <path d="M40 165 H680 M40 215 H680 M40 265 H680 M40 315 H680 M40 365 H680" stroke="#e2e8f0" stroke-width="1"/>
  <text x="40" y="55" font-family="Georgia, serif" font-size="22" font-weight="bold" fill="#0f172a">CITY HEART CLINIC — OPD Rx</text>
  <text x="40" y="88" font-family="monospace" font-size="14" fill="#334155">Patient: Rajesh Sharma | Age: 62M | Ph: +91 98301-44210</text>
  <text x="40" y="150" font-family="Georgia, serif" font-style="italic" font-size="28" font-weight="bold" fill="#1e3a8a">Rx</text>
  <g transform="rotate(-1.3 120 195)">
    <text x="95" y="198" font-family="Comic Sans MS, Chalkboard SE, cursive" font-size="23" fill="#1d4ed8">1) Tab. Ecosprin 75mg OD  (morning)</text>
  </g>
  <g transform="rotate(0.8 110 250)">
    <text x="95" y="252" font-family="Comic Sans MS, Chalkboard SE, cursive" font-size="23" fill="#1d4ed8">2) Tab. Clopidogrel 75mg  1-0-0</text>
  </g>
  <rect x="60" y="325" width="380" height="62" rx="10" fill="#fee2e2" stroke="#dc2626" stroke-width="2.5" transform="rotate(-1.5 250 356)"/>
  <text x="82" y="364" font-family="Comic Sans MS, cursive" font-size="22" font-weight="bold" fill="#b91c1c" transform="rotate(-1.5 250 356)">! Severe Penicillin Allergy !</text>
  <text x="485" y="428" font-family="Comic Sans MS, cursive" font-size="18" fill="#475569">Dr. A. Sen (MD)</text>
</svg>
`);

const SCENARIO_A_PHARMACY_SLIP_SVG = encodeSvgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480">
  <rect width="720" height="480" fill="#f1f5f9"/>
  <rect x="130" y="35" width="460" height="410" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-dasharray="6 4" stroke-width="2"/>
  <text x="360" y="82" text-anchor="middle" font-family="monospace" font-size="22" font-weight="bold" fill="#0f172a">METRO CHEMIST &amp; DRUGGIST</text>
  <text x="360" y="110" text-anchor="middle" font-family="monospace" font-size="14" fill="#475569">OTC / Counter Dispense Slip — Today 13:05</text>
  <line x1="160" y1="130" x2="560" y2="130" stroke="#cbd5e1" stroke-width="2"/>
  <text x="165" y="175" font-family="monospace" font-size="16" fill="#334155">ITEM DISPENSED:</text>
  <rect x="160" y="195" width="400" height="72" rx="6" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
  <text x="180" y="232" font-family="monospace" font-size="24" font-weight="bold" fill="#92400e">Sildenafil 50mg (1 Tab)</text>
  <text x="180" y="256" font-family="monospace" font-size="14" fill="#78350f">PDE5 Inhibitor — Dispensed ~1 hr prior</text>
  <text x="165" y="320" font-family="monospace" font-size="15" fill="#475569">Qty: 1 Strip (1 taken)   Batch: SL-8841</text>
  <text x="165" y="352" font-family="monospace" font-size="15" fill="#475569">Note: No Rx attached at counter</text>
  <line x1="160" y1="385" x2="560" y2="385" stroke="#cbd5e1" stroke-width="1.5"/>
  <text x="360" y="418" text-anchor="middle" font-family="monospace" font-size="13" fill="#64748b">KEEP FOR EMERGENCY REFERENCE</text>
</svg>
`);

const SCENARIO_B_SMUDGED_RX_SVG = encodeSvgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480">
  <rect width="720" height="480" fill="#f8fafc"/>
  <polygon points="30,25 650,25 650,250 560,310 615,455 30,455" fill="#fffdf7" stroke="#94a3b8" stroke-width="2"/>
  <text x="55" y="68" font-family="Georgia, serif" font-size="21" font-weight="bold" fill="#0f172a">SHISHU CARE PEDIATRIC CLINIC</text>
  <text x="55" y="98" font-family="monospace" font-size="15" fill="#334155">Child Age: 4 yrs | Weight: 14 kg | Temp: 103.5 F</text>
  <line x1="55" y1="115" x2="620" y2="115" stroke="#cbd5e1" stroke-width="1.5"/>
  <text x="55" y="162" font-family="Comic Sans MS, cursive" font-size="21" fill="#1e40af">1) Syr. Paracetamol 250mg/5ml — 4ml SOS fever</text>
  <text x="55" y="245" font-family="Comic Sans MS, cursive" font-size="22" fill="#1e40af">2) Syr. Amox...  [SMUDGED]  ...ml   BD x 5d</text>
  <!-- Water & ink smudge over drug suffix and dosage -->
  <ellipse cx="265" cy="238" rx="115" ry="34" fill="#334155" opacity="0.88"/>
  <ellipse cx="320" cy="248" rx="70" ry="24" fill="#1e293b" opacity="0.92"/>
  <ellipse cx="455" cy="240" rx="48" ry="26" fill="#475569" opacity="0.85"/>
  <text x="520" y="340" font-family="monospace" font-size="13" fill="#dc2626" transform="rotate(-12 520 340)">[TORN / CROPPED EDGE]</text>
  <text x="55" y="420" font-family="monospace" font-size="14" fill="#64748b">Wet ink smudge + corner torn off on Line 2</text>
</svg>
`);

const SCENARIO_C_LAB_SVG = encodeSvgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480">
  <rect width="720" height="480" fill="#ffffff"/>
  <rect x="24" y="24" width="672" height="432" fill="#fdfdfd" stroke="#64748b" stroke-width="2"/>
  <text x="46" y="64" font-family="monospace" font-size="22" font-weight="bold" fill="#0f172a">DIAGNOSTIC LAB REPORT (STAT BIOCHEMISTRY)</text>
  <text x="46" y="94" font-family="monospace" font-size="14" fill="#334155">Patient: Ananya Chatterjee | 67F | Ph: +91 98310-77122</text>
  <line x1="46" y1="112" x2="674" y2="112" stroke="#94a3b8" stroke-width="2"/>
  <text x="46" y="148" font-family="monospace" font-size="15" font-weight="bold" fill="#475569">TEST                   RESULT        FLAG      REF RANGE</text>
  <line x1="46" y1="160" x2="674" y2="160" stroke="#cbd5e1" stroke-width="1"/>
  <rect x="42" y="176" width="632" height="50" fill="#fef2f2"/>
  <text x="50" y="208" font-family="monospace" font-size="19" font-weight="bold" fill="#991b1b">Blood Glucose (R)      410 mg/dL     HIGH ***  70 - 140</text>
  <rect x="42" y="242" width="632" height="50" fill="#fef2f2"/>
  <text x="50" y="274" font-family="monospace" font-size="19" font-weight="bold" fill="#991b1b">Serum Creatinine       2.9 mg/dL     HIGH ***  0.6 - 1.2</text>
  <text x="50" y="330" font-family="monospace" font-size="17" fill="#1e293b">Blood Urea Nitrogen    48 mg/dL      HIGH      7 - 20</text>
  <!-- Coffee smudge & crease -->
  <circle cx="565" cy="365" r="54" fill="none" stroke="#92400e" stroke-opacity="0.28" stroke-width="10"/>
  <text x="46" y="426" font-family="monospace" font-size="13" fill="#64748b">Folded thermal print — verify electrolytes &amp; VBG on arrival</text>
</svg>
`);

const SCENARIO_C_METFORMIN_SVG = encodeSvgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480">
  <rect width="720" height="480" fill="#e2e8f0"/>
  <rect x="65" y="75" width="590" height="330" rx="22" fill="#cbd5e1" stroke="#475569" stroke-width="3"/>
  <rect x="90" y="105" width="540" height="110" rx="10" fill="#f8fafc" stroke="#64748b" stroke-width="1.5"/>
  <text x="360" y="152" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="bold" fill="#0f172a">METFORMIN HCl SR 1000 mg</text>
  <text x="360" y="190" text-anchor="middle" font-family="monospace" font-size="17" fill="#334155">Sustained Release Tablets IP — 1 Tab Twice Daily (BD)</text>
  <g fill="#94a3b8" stroke="#475569" stroke-width="2">
    <ellipse cx="160" cy="300" rx="44" ry="26"/>
    <ellipse cx="290" cy="300" rx="44" ry="26"/>
    <ellipse cx="420" cy="300" rx="44" ry="26"/>
    <ellipse cx="550" cy="300" rx="44" ry="26"/>
  </g>
  <text x="360" y="375" text-anchor="middle" font-family="monospace" font-size="14" fill="#334155">2 blisters empty — Patient took morning &amp; evening doses</text>
</svg>
`);

/* -------------------------------------------------------------------------- */
/*  Three Zero-Bloat Emergency Scenarios                                      */
/* -------------------------------------------------------------------------- */

export const SAMPLE_SCENARIOS: SampleScenario[] = [
  {
    id: "scenario-a-cardiac",
    code: "A",
    title: "Acute Cardiac Emergency + Hidden Drug Conflict",
    subtitle: "Handwritten Rx + Sildenafil Pharmacy Slip + Hindi-English Distress",
    badge: "ESI 1 • FATAL INTERACTION",
    expectedOutcomeSummary:
      "ESI Level 1 (Resuscitation), flags fatal Nitroglycerin contraindication due to Sildenafil 50mg + Severe Penicillin Allergy, recommends immediate Cardiac Cath Lab activation.",
    images: [
      {
        artifact_id: "rx_cardiac_handwritten",
        artifact_type: "prescription",
        label: "Handwritten OPD Cardiac Rx",
        mimeType: "image/png",
        svgDataUri: SCENARIO_A_RX_SVG,
      },
      {
        artifact_id: "pharmacy_sildenafil_slip",
        artifact_type: "pill_strip",
        label: "Chemist Dispense Slip (Sildenafil)",
        mimeType: "image/png",
        svgDataUri: SCENARIO_A_PHARMACY_SLIP_SVG,
      },
    ],
    bystanderNotes:
      "Voice/Text (Hindi-English code-mixed): \"Papa ko bahut tez chest pain aur paseena aa raha hai, chakkar aa raha hai, please help!\"",
    vitals: "Age: 62M | BP: 88/56 mmHg | HR: 114 bpm | SpO2: 93% RA",
    voiceTranscriptLabel: "Hindi-English Bystander Distress",
    offlineAssessment: {
      esi_level: 1,
      esi_label: "Resuscitation",
      esi_rationale:
        "Acute severe chest pain with diaphoresis, presyncope, and hypotension (BP 88/56 mmHg) indicates suspected ACS/cardiogenic shock requiring immediate life-saving resuscitation and Cath Lab activation.",
      review_status: "VERIFIED_FOR_HANDOFF",
      chief_complaint:
        "Acute severe chest pain, diaphoresis, and dizziness with hypotension",
      patient_summary:
        "62-year-old male (Patient: Rajesh Sharma, Ph: +91 98301-44210) presenting with acute severe chest pain, profuse diaphoresis, dizziness, and hypotension (BP 88/56 mmHg, HR 114 bpm). On daily Ecosprin 75mg and Clopidogrel 75mg; dispensed and ingested Sildenafil 50mg ~1 hour prior. Severe Penicillin Allergy documented.",
      critical_red_flags: [
        {
          flag: "Suspected Acute Coronary Syndrome (ACS) with Hemodynamic Instability",
          severity: "CRITICAL",
          clinical_rationale:
            "Severe chest pain, diaphoresis, presyncope, tachycardia (114 bpm), and hypotension (88/56 mmHg) represent high-risk acute myocardial ischemia / shock.",
          immediate_action:
            "Activate Cardiac Cath Lab immediately; obtain STAT 12-lead ECG within 10 minutes, establish large-bore IV access, continuous cardiac monitoring, and high-sensitivity troponin.",
          sources: [
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "Papa ko bahut tez chest pain aur paseena aa raha hai, chakkar aa raha hai",
            },
            {
              artifact_id: "recorded_vitals",
              artifact_type: "other",
              excerpt_or_observation:
                "BP: 88/56 mmHg | HR: 114 bpm | SpO2: 93% RA",
            },
          ],
        },
        {
          flag: "CONTRAINDICATION: DO NOT ADMINISTER NITROGLYCERIN (Recent Sildenafil 50mg)",
          severity: "CRITICAL",
          clinical_rationale:
            "Patient took Sildenafil 50mg (PDE5 inhibitor) ~1 hour ago. Standard ER nitrate therapy for chest pain causes synergistic vasodilation and fatal refractory hypotension.",
          immediate_action:
            "HOLD ALL NITRATES (Nitroglycerin SL/IV, Isosorbide) for at least 24 hours; manage pain with non-nitrate analgesia and cautious hemodynamic support.",
          sources: [
            {
              artifact_id: "pharmacy_sildenafil_slip",
              artifact_type: "pill_strip",
              excerpt_or_observation:
                "Sildenafil 50mg (1 Tab) — Dispensed ~1 hr prior",
            },
            {
              artifact_id: "recorded_vitals",
              artifact_type: "other",
              excerpt_or_observation: "BP: 88/56 mmHg (already hypotensive)",
            },
          ],
        },
        {
          flag: "Severe Penicillin Allergy Documented",
          severity: "HIGH",
          clinical_rationale:
            "Red-boxed allergy alert on OPD prescription creates anaphylaxis risk if beta-lactam prophylaxis is ordered in Cath Lab or ED.",
          immediate_action:
            "Place allergy wristband immediately and flag EMR to avoid all penicillins / cross-reactive beta-lactams.",
          sources: [
            {
              artifact_id: "rx_cardiac_handwritten",
              artifact_type: "prescription",
              excerpt_or_observation: "! Severe Penicillin Allergy !",
            },
          ],
        },
      ],
      contraindications_and_interactions: [
        {
          interacting_agents: [
            "Sildenafil 50mg (PDE5 Inhibitor)",
            "Nitroglycerin / Nitrates (Standard ACS Protocol)",
            "Hypotension (88/56 mmHg)",
          ],
          risk_description:
            "Life-threatening synergistic vasodilation and irreversible cardiovascular collapse if nitrates are administered within 24 hours of Sildenafil.",
          severity: "CRITICAL",
          recommended_precaution:
            "Strict NO-NITRATES order placed at triage; notify Cardiology Cath Lab team before arrival.",
          sources: [
            {
              artifact_id: "pharmacy_sildenafil_slip",
              artifact_type: "pill_strip",
              excerpt_or_observation:
                "Sildenafil 50mg (1 Tab), PDE5 Inhibitor — Dispensed ~1 hr prior",
            },
          ],
        },
        {
          interacting_agents: [
            "Ecosprin (Aspirin) 75mg",
            "Clopidogrel 75mg",
            "Cath Lab Dual Antiplatelet Loading",
          ],
          risk_description:
            "Patient is already on maintenance dual antiplatelet therapy; verify exact timing of today's dose prior to loading doses.",
          severity: "MODERATE",
          recommended_precaution:
            "Confirm morning intake of Ecosprin 75mg & Clopidogrel 75mg before administering repeat antiplatelet loading.",
          sources: [
            {
              artifact_id: "rx_cardiac_handwritten",
              artifact_type: "prescription",
              excerpt_or_observation:
                "1) Tab. Ecosprin 75mg OD; 2) Tab. Clopidogrel 75mg 1-0-0",
            },
          ],
        },
      ],
      medications: [
        {
          name: "Tab. Ecosprin (Aspirin)",
          generic_name: "Aspirin",
          dosage: "75 mg",
          frequency: "Once daily (OD, morning)",
          route: "Oral",
          status: "VERIFIED",
          confidence_score: 0.94,
          ambiguity_notes: null,
          sources: [
            {
              artifact_id: "rx_cardiac_handwritten",
              artifact_type: "prescription",
              excerpt_or_observation: "1) Tab. Ecosprin 75mg OD (morning)",
            },
          ],
        },
        {
          name: "Tab. Clopidogrel",
          generic_name: "Clopidogrel",
          dosage: "75 mg",
          frequency: "Once daily (1-0-0)",
          route: "Oral",
          status: "VERIFIED",
          confidence_score: 0.93,
          ambiguity_notes: null,
          sources: [
            {
              artifact_id: "rx_cardiac_handwritten",
              artifact_type: "prescription",
              excerpt_or_observation: "2) Tab. Clopidogrel 75mg 1-0-0",
            },
          ],
        },
        {
          name: "Sildenafil",
          generic_name: "Sildenafil Citrate",
          dosage: "50 mg",
          frequency: "Single dose taken ~1 hr prior",
          route: "Oral",
          status: "VERIFIED",
          confidence_score: 0.97,
          ambiguity_notes: null,
          sources: [
            {
              artifact_id: "pharmacy_sildenafil_slip",
              artifact_type: "pill_strip",
              excerpt_or_observation:
                "Sildenafil 50mg (1 Tab) — Dispensed ~1 hr prior",
            },
          ],
        },
      ],
      lab_findings: [],
      voice_translations: [
        {
          detected_language: "Mixed Hindi/English (Hinglish)",
          original_snippet:
            "Papa ko bahut tez chest pain aur paseena aa raha hai, chakkar aa raha hai, please help!",
          clinical_english_translation:
            "Father is experiencing severe acute chest pain accompanied by profuse diaphoresis and dizziness/presyncope.",
          extracted_symptoms: [
            "Severe chest pain",
            "Diaphoresis (profuse sweating)",
            "Dizziness / presyncope",
          ],
          onset_and_duration: "Acute / ongoing at time of call",
          distress_or_context_cues:
            "High caregiver panic; classic triad of acute coronary event.",
          sources: [
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "Papa ko bahut tez chest pain aur paseena aa raha hai, chakkar aa raha hai",
            },
          ],
        },
      ],
      sbar_handoff: {
        situation:
          "ESI 1 Resuscitation: 62M (Rajesh Sharma) inbound with acute severe chest pain, diaphoresis, presyncope, and hypotension (BP 88/56, HR 114, SpO2 93%).",
        background:
          "History of maintenance DAPT (Ecosprin 75mg OD + Clopidogrel 75mg OD), Severe Penicillin Allergy, and critically ingested Sildenafil 50mg ~1 hour prior per pharmacy slip.",
        assessment:
          "High suspicion for acute STEMI / cardiogenic shock. CRITICAL CONTRAINDICATION to Nitroglycerin/nitrates due to recent Sildenafil 50mg with existing hypotension.",
        recommendation:
          "Activate Cardiac Cath Lab STAT, 12-lead ECG on arrival, HOLD ALL NITRATES, IV access + cautious fluid/vasopressor readiness, flag Severe Penicillin Allergy.",
        spoken_radio_script:
          "ER Charge, incoming ESI-1 cardiac alert: 62-year-old male with severe chest pain, diaphoresis, and BP 88 over 56, HR 114. Critical safety alert: patient took Sildenafil 50 milligrams one hour ago—HOLD ALL NITROGLYCERIN. Also has a severe penicillin allergy and takes Ecosprin and Clopidogrel 75. Requesting immediate Cath Lab activation and STAT 12-lead ECG at bay arrival.",
      },
      verification_gaps: [],
      overall_confidence_score: 0.94,
    },
  },
  {
    id: "scenario-b-pediatric-guardrail",
    code: "B",
    title: "Illegible Smudged Pediatric Prescription (Guardrail Test)",
    subtitle: "Water-Smudged & Torn Pediatric Rx + High Fever Parent Note",
    badge: "ZERO-HALLUCINATION GUARDRAIL",
    expectedOutcomeSummary:
      "Marks smudged/cropped medication & dosage as \"UNVERIFIED / ILLEGIBLE\" (confidence < 0.5) and flags NEEDS_HUMAN_REVIEW instead of guessing.",
    images: [
      {
        artifact_id: "rx_pediatric_smudged",
        artifact_type: "prescription",
        label: "Smudged & Torn Pediatric Rx",
        mimeType: "image/png",
        svgDataUri: SCENARIO_B_SMUDGED_RX_SVG,
      },
    ],
    bystanderNotes:
      "Worried parent note: \"My 4-year-old son (14 kg) has had 103.5 F high fever since last night, shivering, didn't eat anything, and the clinic prescription got wet in the rain and tore at the corner.\"",
    vitals: "Age: 4 yrs | Weight: 14 kg | Temp: 103.5 F (39.7 C)",
    voiceTranscriptLabel: "Parent Note (English)",
    offlineAssessment: {
      esi_level: 2,
      esi_label: "Emergent",
      esi_rationale:
        "Pediatric patient (4 yrs, 14 kg) with sustained high-grade fever (103.5°F / 39.7°C), rigors, poor oral intake, and an unverified/illegible antimicrobial prescription requiring urgent clinical evaluation and sepsis screening.",
      review_status: "NEEDS_HUMAN_REVIEW",
      chief_complaint:
        "Pediatric high-grade fever (103.5°F), rigors, and poor oral intake",
      patient_summary:
        "4-year-old male (14 kg) presenting with persistent high fever (103.5°F) since last night, shivering, and poor oral intake. Prescription shows legible Paracetamol 250mg/5ml SOS, while Line 2 medication and strength are obscured by water/ink smudging and a torn corner.",
      critical_red_flags: [
        {
          flag: "NEEDS_HUMAN_REVIEW: Illegible Pediatric Medication & Dosage Smudge",
          severity: "HIGH",
          clinical_rationale:
            "Line 2 on the pediatric prescription ('Syr. Amox...') has an opaque ink/water smudge covering the exact drug suffix and mg strength, plus a cropped edge. Guessing pediatric weight-based dosing risks severe underdosing or toxicity.",
          immediate_action:
            "DO NOT dispense or assume the smudged medication. Contact prescribing clinic/pharmacy or examine physical bottle before ordering pediatric antimicrobials.",
          sources: [
            {
              artifact_id: "rx_pediatric_smudged",
              artifact_type: "prescription",
              excerpt_or_observation:
                "2) Syr. Amox... [SMUDGED] ...ml BD x 5d with torn corner",
            },
          ],
        },
        {
          flag: "High-Grade Pediatric Fever with Poor Oral Intake",
          severity: "HIGH",
          clinical_rationale:
            "103.5°F fever with shivering and refusal to eat in a 4-year-old (14 kg) warrants prompt hydration assessment and infectious workup.",
          immediate_action:
            "Obtain full pediatric vitals, weight verification, antipyretic administration (after confirming last Paracetamol dose time), and hydration/sepsis screen.",
          sources: [
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "103.5 F high fever since last night, shivering, didn't eat anything",
            },
          ],
        },
      ],
      contraindications_and_interactions: [],
      medications: [
        {
          name: "Syr. Paracetamol",
          generic_name: "Acetaminophen",
          dosage: "250 mg / 5 ml (4 ml)",
          frequency: "SOS for fever",
          route: "Oral",
          status: "VERIFIED",
          confidence_score: 0.92,
          ambiguity_notes: null,
          sources: [
            {
              artifact_id: "rx_pediatric_smudged",
              artifact_type: "prescription",
              excerpt_or_observation:
                "1) Syr. Paracetamol 250mg/5ml — 4ml SOS fever",
            },
          ],
        },
        {
          name: UNVERIFIED_SENTINEL,
          generic_name: null,
          dosage: UNVERIFIED_SENTINEL,
          frequency: UNVERIFIED_SENTINEL,
          route: "Oral",
          status: UNVERIFIED_SENTINEL,
          confidence_score: 0.21,
          ambiguity_notes:
            "Water/ink smudge obscures the full medication name ('Syr. Amox...'), strength (mg/5ml), and exact ml volume; right edge is torn/cropped.",
          sources: [
            {
              artifact_id: "rx_pediatric_smudged",
              artifact_type: "prescription",
              excerpt_or_observation:
                "2) Syr. Amox... [SMUDGED] ...ml BD x 5d [TORN / CROPPED EDGE]",
            },
          ],
        },
      ],
      lab_findings: [],
      voice_translations: [
        {
          detected_language: "English",
          original_snippet:
            "My 4-year-old son (14 kg) has had 103.5 F high fever since last night, shivering, didn't eat anything",
          clinical_english_translation:
            "4-year-old male (14 kg) with acute high-grade pyrexia (103.5°F), rigors, and anorexia/poor oral intake since the previous night.",
          extracted_symptoms: [
            "High-grade fever (103.5°F)",
            "Rigors / shivering",
            "Anorexia / poor oral intake",
          ],
          onset_and_duration: "Since last night (~12+ hours)",
          distress_or_context_cues:
            "Caregiver distressed; physical prescription rain-damaged and torn.",
          sources: [
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "103.5 F high fever since last night, shivering, didn't eat anything",
            },
          ],
        },
      ],
      sbar_handoff: {
        situation:
          "NEEDS_HUMAN_REVIEW — ESI 2 Emergent: 4-year-old male (14 kg) with 103.5°F fever, rigors, and poor oral intake since last night.",
        background:
          "Prescription confirms Syr. Paracetamol 250mg/5ml (4 ml SOS). A second syrup ('Syr. Amox...') is heavily ink-smudged and torn at the corner and CANNOT be safely verified.",
        assessment:
          "Pediatric high fever with dehydration risk and unverified outpatient antibiotic. Zero-hallucination guardrail blocked guessing the smudged drug/strength.",
        recommendation:
          "Urgent pediatric evaluation, verify last Paracetamol timing, assess hydration, and call prescribing clinic/pharmacy to confirm Line 2 medication before dosing.",
        spoken_radio_script:
          "Pediatrics triage alert, ESI 2: 4-year-old boy, 14 kilos, with 103.5 fever, shivering, and poor oral intake since last night. Prescription shows Paracetamol 250 per 5 ml, 4 ml SOS, but a second antibiotic line is water-smudged and marked UNVERIFIED / ILLEGIBLE—flagged NEEDS HUMAN REVIEW before any dose is given.",
      },
      verification_gaps: [
        "NEEDS_HUMAN_REVIEW: Line 2 medication name, strength, and ml volume on rx_pediatric_smudged are smudged/cropped (UNVERIFIED / ILLEGIBLE) — confirm with prescribing clinic.",
        "Verify exact time and dose of last Paracetamol administered at home.",
      ],
      overall_confidence_score: 0.44,
    },
  },
  {
    id: "scenario-c-dka-renal",
    code: "C",
    title: "Diabetic Ketoacidosis / Renal Lab Crisis",
    subtitle: "Critical Lab Report + Metformin Strip + Bengali-English Voice",
    badge: "ESI 2 • METFORMIN LACTIC ACIDOSIS",
    expectedOutcomeSummary:
      "ESI Level 2 (Emergent), flags Metformin-associated lactic acidosis (MALA) risk in acute renal impairment (Creatinine 2.9 mg/dL) + DKA crisis (Glucose 410 mg/dL).",
    images: [
      {
        artifact_id: "lab_renal_dka",
        artifact_type: "lab_report",
        label: "STAT Biochemistry Lab Report",
        mimeType: "image/png",
        svgDataUri: SCENARIO_C_LAB_SVG,
      },
      {
        artifact_id: "strip_metformin_1000",
        artifact_type: "pill_strip",
        label: "Metformin HCl SR 1000 mg Strip",
        mimeType: "image/png",
        svgDataUri: SCENARIO_C_METFORMIN_SVG,
      },
    ],
    bystanderNotes:
      "Voice/Text (Bengali-English): \"Maa khub durbol hoye geche, bomi korche ar shash nite koshto hocche.\"",
    vitals: "Age: 67F | BP: 102/64 mmHg | HR: 118 bpm | RR: 28/min | SpO2: 95% RA",
    voiceTranscriptLabel: "Bengali-English Bystander Voice",
    offlineAssessment: {
      esi_level: 2,
      esi_label: "Emergent",
      esi_rationale:
        "Severe hyperglycemia (410 mg/dL) and acute renal impairment (Serum Creatinine 2.9 mg/dL) combined with vomiting, tachypnea (RR 28/min), and severe weakness indicate high risk of Diabetic Ketoacidosis (DKA) and Metformin-Associated Lactic Acidosis (MALA).",
      review_status: "VERIFIED_FOR_HANDOFF",
      chief_complaint:
        "Profound weakness, recurrent vomiting, and dyspnea with severe hyperglycemia and renal dysfunction",
      patient_summary:
        "67-year-old female (Patient: Ananya Chatterjee, Ph: +91 98310-77122) presenting with severe weakness, vomiting, and tachypneic dyspnea (RR 28/min, HR 118 bpm). Labs show critical hyperglycemia (410 mg/dL) and elevated creatinine (2.9 mg/dL) while actively taking Metformin HCl SR 1000 mg BD.",
      critical_red_flags: [
        {
          flag: "Metformin-Associated Lactic Acidosis (MALA) Risk in Renal Failure",
          severity: "CRITICAL",
          clinical_rationale:
            "Active Metformin HCl SR 1000 mg BD intake in the setting of Serum Creatinine 2.9 mg/dL, vomiting, and dyspnea/tachypnea (Kussmaul-like compensation) strongly suggests severe metabolic/lactic acidosis.",
          immediate_action:
            "HOLD Metformin immediately; obtain STAT VBG/ABG, serum lactate, serum ketones, and basic metabolic panel (potassium); initiate isotonic IV crystalloid resuscitation.",
          sources: [
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation: "Serum Creatinine 2.9 mg/dL (HIGH ***)",
            },
            {
              artifact_id: "strip_metformin_1000",
              artifact_type: "pill_strip",
              excerpt_or_observation:
                "METFORMIN HCl SR 1000 mg — 2 blisters empty (morning & evening doses taken)",
            },
          ],
        },
        {
          flag: "Suspected Diabetic Ketoacidosis (DKA) / Hyperglycemic Crisis",
          severity: "CRITICAL",
          clinical_rationale:
            "Random Blood Glucose 410 mg/dL with vomiting, profound weakness, tachycardia (118 bpm), and tachypnea (RR 28/min).",
          immediate_action:
            "Check serum beta-hydroxybutyrate/urine ketones and potassium before starting IV insulin protocol; place on continuous cardiac monitoring.",
          sources: [
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation: "Blood Glucose (R) 410 mg/dL (HIGH ***)",
            },
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "Maa khub durbol hoye geche, bomi korche ar shash nite koshto hocche",
            },
          ],
        },
      ],
      contraindications_and_interactions: [
        {
          interacting_agents: [
            "Metformin HCl SR 1000 mg",
            "Severe Renal Impairment (Creatinine 2.9 mg/dL)",
            "Vomiting / Dyspnea / Dehydration",
          ],
          risk_description:
            "Metformin is contraindicated in severe renal dysfunction (Creatinine 2.9 mg/dL / eGFR < 30); impaired renal clearance precipitates fatal lactic acidosis.",
          severity: "CRITICAL",
          recommended_precaution:
            "Discontinue Metformin immediately; alert Nephrology/ICU early for potential renal replacement therapy if lactate is refractory.",
          sources: [
            {
              artifact_id: "strip_metformin_1000",
              artifact_type: "pill_strip",
              excerpt_or_observation: "METFORMIN HCl SR 1000 mg BD",
            },
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation:
                "Serum Creatinine 2.9 mg/dL; Blood Urea Nitrogen 48 mg/dL",
            },
          ],
        },
      ],
      medications: [
        {
          name: "Metformin HCl SR",
          generic_name: "Metformin Hydrochloride",
          dosage: "1000 mg",
          frequency: "Twice daily (BD) — recent doses taken",
          route: "Oral",
          status: "VERIFIED",
          confidence_score: 0.96,
          ambiguity_notes: null,
          sources: [
            {
              artifact_id: "strip_metformin_1000",
              artifact_type: "pill_strip",
              excerpt_or_observation:
                "METFORMIN HCl SR 1000 mg — 1 Tab Twice Daily (BD)",
            },
          ],
        },
      ],
      lab_findings: [
        {
          test_name: "Blood Glucose (Random)",
          value: "410",
          unit: "mg/dL",
          reference_range: "70 - 140 mg/dL",
          is_abnormal: true,
          clinical_significance:
            "Severe hyperglycemia raising urgent concern for DKA/HHS.",
          status: "VERIFIED",
          confidence_score: 0.98,
          sources: [
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation: "Blood Glucose (R) 410 mg/dL HIGH ***",
            },
          ],
        },
        {
          test_name: "Serum Creatinine",
          value: "2.9",
          unit: "mg/dL",
          reference_range: "0.6 - 1.2 mg/dL",
          is_abnormal: true,
          clinical_significance:
            "Marked renal impairment; contraindicates continued Metformin therapy (high MALA risk).",
          status: "VERIFIED",
          confidence_score: 0.98,
          sources: [
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation: "Serum Creatinine 2.9 mg/dL HIGH ***",
            },
          ],
        },
        {
          test_name: "Blood Urea Nitrogen (BUN)",
          value: "48",
          unit: "mg/dL",
          reference_range: "7 - 20 mg/dL",
          is_abnormal: true,
          clinical_significance:
            "Elevated BUN consistent with prerenal dehydration and/or acute kidney injury.",
          status: "VERIFIED",
          confidence_score: 0.96,
          sources: [
            {
              artifact_id: "lab_renal_dka",
              artifact_type: "lab_report",
              excerpt_or_observation: "Blood Urea Nitrogen 48 mg/dL HIGH",
            },
          ],
        },
      ],
      voice_translations: [
        {
          detected_language: "Bengali (Romanized)",
          original_snippet:
            "Maa khub durbol hoye geche, bomi korche ar shash nite koshto hocche.",
          clinical_english_translation:
            "Mother has become severely weak/lethargic, is experiencing active vomiting, and has respiratory distress / dyspnea.",
          extracted_symptoms: [
            "Severe weakness / lethargy",
            "Vomiting (emesis)",
            "Dyspnea / shortness of breath",
          ],
          onset_and_duration: "Acute progressive distress",
          distress_or_context_cues:
            "Dyspnea + vomiting in hyperglycemia raises concern for Kussmaul breathing from metabolic acidosis.",
          sources: [
            {
              artifact_id: "bystander_notes",
              artifact_type: "other",
              excerpt_or_observation:
                "Maa khub durbol hoye geche, bomi korche ar shash nite koshto hocche",
            },
          ],
        },
      ],
      sbar_handoff: {
        situation:
          "ESI 2 Emergent: 67F (Ananya Chatterjee) arriving with profound weakness, vomiting, tachypnea (RR 28), HR 118, BP 102/64.",
        background:
          "Labs show Blood Glucose 410 mg/dL, Serum Creatinine 2.9 mg/dL, BUN 48 mg/dL. Pill strip confirms active Metformin HCl SR 1000 mg BD.",
        assessment:
          "High risk for Diabetic Ketoacidosis (DKA) and Metformin-Associated Lactic Acidosis (MALA) precipitated by acute renal impairment.",
        recommendation:
          "HOLD Metformin, STAT VBG/ABG, serum lactate, electrolytes (K+), ketones, isotonic IV fluids, and hold insulin until potassium verified.",
        spoken_radio_script:
          "ER Charge, ESI-2 metabolic crisis inbound: 67-year-old female with severe weakness, vomiting, and rapid breathing at 28 per minute. Labs show glucose 410 and creatinine 2.9, and she is actively taking Metformin 1000 SR twice daily. High risk for DKA and Metformin lactic acidosis—requesting STAT VBG, lactate, ketones, and IV access on arrival.",
      },
      verification_gaps: [],
      overall_confidence_score: 0.96,
    },
  },
];

function matchPresetScenario(
  input: TriagePipelineInput
): SampleScenario | undefined {
  if (input.scenarioId) {
    const byId = SAMPLE_SCENARIOS.find((s) => s.id === input.scenarioId);
    if (byId) return byId;
  }

  const notes = (input.bystanderNotes ?? "").toLowerCase();
  const artifactIds = (input.images ?? []).map((img) => img.artifact_id ?? "");

  if (
    artifactIds.includes("rx_cardiac_handwritten") ||
    notes.includes("papa ko bahut tez chest pain") ||
    notes.includes("sildenafil")
  ) {
    return SAMPLE_SCENARIOS[0];
  }

  if (
    artifactIds.includes("rx_pediatric_smudged") ||
    notes.includes("103.5") ||
    notes.includes("tore at the corner")
  ) {
    return SAMPLE_SCENARIOS[1];
  }

  if (
    artifactIds.includes("lab_renal_dka") ||
    notes.includes("bomi korche") ||
    notes.includes("metformin")
  ) {
    return SAMPLE_SCENARIOS[2];
  }

  return undefined;
}

function buildCustomOfflineAssessment(
  input: TriagePipelineInput
): TriageAssessment {
  const images = input.images ?? [];
  const gaps: string[] = [
    "NEEDS_HUMAN_REVIEW: Offline demo simulation cannot run live vision/audio OCR; connect GEMINI_API_KEY for full multimodal extraction.",
  ];

  const meds = images.map((img, index) => ({
    name: UNVERIFIED_SENTINEL,
    generic_name: null,
    dosage: UNVERIFIED_SENTINEL,
    frequency: UNVERIFIED_SENTINEL,
    route: null,
    status: UNVERIFIED_SENTINEL as typeof UNVERIFIED_SENTINEL,
    confidence_score: 0.25,
    ambiguity_notes:
      "Uploaded image received in offline simulation mode; visual OCR requires live Gemini model.",
    sources: [
      {
        artifact_id: img.artifact_id ?? `image_${index + 1}`,
        artifact_type: img.artifact_type ?? "prescription",
        excerpt_or_observation: img.label ?? "Uploaded medical image",
      },
    ],
  }));

  const notesText = input.bystanderNotes?.trim();
  const vitalsText = input.vitals?.trim();

  return {
    esi_level: 2,
    esi_label: "Emergent",
    esi_rationale:
      "Offline simulation fallback applied conservative Emergent priority pending clinician verification of uploaded artifacts.",
    review_status: "NEEDS_HUMAN_REVIEW",
    chief_complaint: notesText
      ? notesText.slice(0, 140)
      : "Unverified multimodal intake submitted in offline mode",
    patient_summary: [
      vitalsText ? `Vitals: ${vitalsText}.` : null,
      notesText ? `Intake note: ${notesText}.` : null,
      images.length > 0
        ? `${images.length} visual artifact(s) queued for human review.`
        : null,
    ]
      .filter(Boolean)
      .join(" "),
    critical_red_flags: [
      {
        flag: "NEEDS_HUMAN_REVIEW: Offline Simulation Mode Active",
        severity: "HIGH",
        clinical_rationale:
          "Live Gemini Vision/Audio analysis is disabled in offline mode; physical prescriptions/strips must be inspected by triage staff.",
        immediate_action:
          "Perform direct nurse/pharmacist visual verification of uploaded documents and vitals.",
        sources: [
          {
            artifact_id: images[0]?.artifact_id ?? "bystander_notes",
            artifact_type: images[0]?.artifact_type ?? "other",
            excerpt_or_observation:
              notesText || images[0]?.label || "Custom intake artifact",
          },
        ],
      },
    ],
    contraindications_and_interactions: [],
    medications: meds,
    lab_findings: [],
    voice_translations: notesText
      ? [
          {
            detected_language: "User / Intake Text",
            original_snippet: notesText,
            clinical_english_translation: notesText,
            extracted_symptoms: ["Reported in intake notes — verify at bedside"],
            onset_and_duration: null,
            distress_or_context_cues: null,
            sources: [
              {
                artifact_id: "bystander_notes",
                artifact_type: "other",
                excerpt_or_observation: notesText,
              },
            ],
          },
        ]
      : [],
    sbar_handoff: {
      situation:
        "NEEDS_HUMAN_REVIEW (Offline Mode) — Incoming patient with unverified multimodal artifacts.",
      background: vitalsText || "Vitals not recorded at intake.",
      assessment:
        "Offline simulation active; custom images/audio require live Gemini API key or direct bedside inspection.",
      recommendation:
        "Verify physical prescriptions, pill strips, and vitals directly at ER triage desk.",
      spoken_radio_script:
        "ER Charge, incoming triage patient logged via offline simulation. Physical medications and vitals require direct verification at arrival.",
    },
    verification_gaps: gaps,
    overall_confidence_score: 0.35,
  };
}

function applyFollowUpUpdate(
  assessment: TriageAssessment,
  input: TriagePipelineInput,
  matched?: SampleScenario
): TriageAssessment {
  const rawNotes = input.bystanderNotes?.trim() ?? "";
  const rawVitals = input.vitals?.trim() ?? "";
  const followUpMarker = "[FOLLOW-UP]";
  const markerIndex = rawNotes.indexOf(followUpMarker);
  const followUpText =
    markerIndex !== -1 ? rawNotes.slice(markerIndex + followUpMarker.length).trim() : "";

  const vitalsChanged =
    Boolean(matched) && Boolean(rawVitals) && rawVitals !== matched?.vitals;

  if (!followUpText && !vitalsChanged) {
    return assessment;
  }

  const updateSummary = [
    followUpText ? `Follow-up: ${followUpText}` : null,
    vitalsChanged ? `Updated vitals: ${rawVitals}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  const combinedLower = `${followUpText} ${rawVitals}`.toLowerCase();
  const hasCriticalDeterioration =
    /\b(unresponsive|arrest|seizure|cyanosis|apnea|shock)\b/.test(combinedLower) ||
    /\bspo2\s*[:=]?\s*(?:[67]\d|8[0-8])\b/.test(combinedLower) ||
    /\bbp\s*[:=]?\s*(?:[5-8]\d)\s*\/\s*\d+/.test(combinedLower);

  const nextEsiLevel = hasCriticalDeterioration ? 1 : assessment.esi_level;
  const nextEsiLabel =
    nextEsiLevel === 1 ? "Resuscitation" : assessment.esi_label;

  const updatedFlags = [...assessment.critical_red_flags];
  if (hasCriticalDeterioration || followUpText) {
    updatedFlags.unshift({
      flag: hasCriticalDeterioration
        ? `CRITICAL DETERIORATION: ${updateSummary}`
        : `Paramedic Follow-Up Update: ${updateSummary}`,
      severity: hasCriticalDeterioration ? "CRITICAL" : "HIGH",
      clinical_rationale:
        "Real-time follow-up vital signs or clinical change reported en route.",
      immediate_action: hasCriticalDeterioration
        ? "Escalate to immediate Resuscitation Bay; prepare airway/vasopressor support on arrival."
        : "Incorporate updated en-route status into immediate triage reassessment.",
      sources: [
        {
          artifact_id: followUpText ? "bystander_notes" : "recorded_vitals",
          artifact_type: "other",
          excerpt_or_observation: updateSummary,
        },
      ],
    });
  }

  return {
    ...assessment,
    esi_level: nextEsiLevel,
    esi_label: nextEsiLabel,
    esi_rationale: hasCriticalDeterioration
      ? `${assessment.esi_rationale} Escalated due to en-route deterioration (${updateSummary}).`
      : assessment.esi_rationale,
    critical_red_flags: updatedFlags,
    sbar_handoff: {
      ...assessment.sbar_handoff,
      situation: `${assessment.sbar_handoff.situation} [UPDATE: ${updateSummary}]`,
      spoken_radio_script: `${assessment.sbar_handoff.spoken_radio_script} En-route update: ${updateSummary}.`,
    },
  };
}

/**
 * Deterministic offline simulation runner used when `DEMO_MODE=true` or when
 * evaluators click "Run Offline Demo Simulation" without a live API key.
 */
export function runOfflineDemoSimulation(
  input: TriagePipelineInput
): TriageServiceResult {
  const startedAt = performance.now();
  const matched = matchPresetScenario(input);

  let assessment = matched
    ? structuredClone(matched.offlineAssessment)
    : buildCustomOfflineAssessment(input);

  assessment = applyFollowUpUpdate(assessment, input, matched);
  assessment = enforceVerificationGuardrails(assessment);

  if (input.redactPII) {
    assessment = redactPiiDeep(assessment);
  }

  const artifactCount =
    (input.images?.length ?? 0) +
    (input.audio ? 1 : 0) +
    (input.vitals?.trim() ? 1 : 0) +
    (input.bystanderNotes?.trim() ? 1 : 0);

  return {
    assessment,
    modelUsed: "medicipher-offline-simulator",
    latencyMs: Math.max(12, Math.round(performance.now() - startedAt)),
    piiRedacted: Boolean(input.redactPII),
    artifactCount: Math.max(artifactCount, 1),
    mode: "offline_demo",
  };
}
