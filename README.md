# MediCipher — Universal Multimodal Bridge for Emergency Medical Triage

> **PromptWars Hackathon Submission** | Built with Next.js (App Router, TypeScript), Tailwind CSS, and `@google/genai`

---

## 1. Project Overview

In real-world medical emergencies, critical patient history arrives in fragmented, chaotic forms: cursive doctor prescriptions smudged by rain, loose blister pill strips, folded diagnostic lab slips, and panicked voice notes spoken in regional languages (Hindi, Bengali, English, or code-switched speech).

**MediCipher** acts as a universal multimodal bridge between distressed human intent and structured Emergency Room (ER) clinical systems—converting raw photos, audio recordings, and bystander vitals into **verified ESI Level 1–5 triage actions**, **cross-modal drug/lab conflict alerts**, **source-cited medication tables**, and a **scannable SBAR QR handoff** in seconds.

---

## 2. Chosen Vertical & Target Persona

- **Vertical:** Healthcare & Emergency Response
- **Primary Persona:** Panicked family bystander, first responder, or ambulance paramedic transporting a patient with messy, unorganized medical history into an unfamiliar ER.
- **Receiving Persona:** ER Triage Charge Nurse and Attending Physician needing immediate, verified, zero-hallucination clinical context (`SBAR`, contraindications, allergies, and ESI priority) before administering first-line emergency drugs.

---

## 3. Approach & Logic

MediCipher processes multimodal inputs through a deterministic, 4-stage clinical synthesis pipeline (`src/lib/geminiService.ts` + `src/lib/prompts.ts` + `src/lib/schema.ts`):

### Stage 1 — Multimodal Grounding & Artifact Manifesting
Every uploaded medical photo (`image/jpeg`, `image/png`, `image/webp`), voice note (`audio/webm`, `audio/mp3`, `audio/wav`), vital sign string, and bystander note is tagged with a unique `artifact_id` and `artifact_type` (`prescription`, `pill_strip`, `lab_report`, `voice_note`, `clinical_photo`) before being sent to Gemini (`gemini-4-hydrogen` primary, with automatic fallback to `gemini-4-neon` and `gemini-2.5-flash`).

### Stage 2 — Multilingual Voice & Distress Translation
Panicked Hindi, Bengali, and English voice recordings or text notes are transcribed/transliterated and mapped into standardized clinical English terminology (e.g., *"seene mein dard aur paseena"* → acute chest pain + diaphoresis; *"bomi korche ar shash nite koshto"* → emesis + respiratory distress/dyspnea).

### Stage 3 — Cross-Modal Conflict & Contraindication Detection
Active symptoms and standard ER interventions are cross-referenced against extracted medications and lab results to surface hidden life-threatening conflicts:
- **Example (Scenario A):** Severe chest pain + hypotension (`88/56 mmHg`) + recent **Sildenafil 50 mg** pharmacy slip → triggers a **CRITICAL Nitroglycerin Contraindication** alert alongside **Severe Penicillin Allergy** and recommends immediate **Cardiac Cath Lab** activation.
- **Example (Scenario C):** Vomiting + dyspnea + Blood Glucose `410 mg/dL` + Serum Creatinine `2.9 mg/dL` + **Metformin SR 1000 mg** strip → flags **Metformin-Associated Lactic Acidosis (MALA)** risk in acute renal failure and suspected **DKA**.

### Stage 4 — ESI Leveling (1–5) & Zero-Hallucination Confidence Guardrails
The Gemini call runs at `temperature: 0.1` with strict OpenAPI structured output (`TRIAGE_RESPONSE_SCHEMA`). Both prompt instructions and server-side post-processing (`enforceVerificationGuardrails`) enforce:
- **Never Guess Illegible Handwriting:** Smudged, torn, or cropped drug names, strengths, or frequencies MUST be emitted as `"UNVERIFIED / ILLEGIBLE"` with `confidence_score < 0.5`.
- **Mandatory Human Review Escalation:** Any `"UNVERIFIED / ILLEGIBLE"` item, `confidence_score < 0.5`, or non-empty `verification_gaps` automatically forces `review_status: "NEEDS_HUMAN_REVIEW"`.
- **Source Traceability:** Every red flag, interaction, medication, lab finding, and translation must cite its exact `artifact_id` and observed excerpt.

---

## 4. How the Solution Works

### System Architecture

```mermaid
flowchart LR
    A["Multimodal Inputs<br/>Rx / Pill Strip / Lab Photos<br/>MediaRecorder Voice + Vitals"] --> B["Next.js Client UI<br/>InputPanel + Canvas PNG Rasterizer"]
    B -->|"POST /api/triage (JSON)"| C["API Validation Layer<br/>MIME, Size <= 16 MB, Base64 Checks"]
    C -->|"DEMO_MODE=true or Offline"| D["Offline Demo Simulator<br/>3 Zero-Bloat SVG Scenarios"]
    C -->|"Live Gemini Mode"| E["Gemini Service (@google/genai)<br/>gemini-4-hydrogen -> gemini-4-neon<br/>temp=0.1 + responseSchema"]
    D --> F["Post-Processing Guardrails<br/>Clamp < 0.5 + NEEDS_HUMAN_REVIEW<br/>Optional PII Redaction"]
    E --> F
    F --> G["ER Triage Dashboard<br/>ESI Banner, Red Flags, Med Table,<br/>Follow-Up Reassessment & SBAR QR"]
```

### Tech Stack
- **Framework:** Next.js 16 (App Router, TypeScript `strict: true`)
- **Styling:** Tailwind CSS v4 (WCAG AA+ high-contrast dark clinical theme)
- **AI SDK:** `@google/genai` (`GoogleGenAI` with `responseMimeType: "application/json"` and `responseSchema`)
- **QR Handoff:** Zero-dependency pure-TypeScript ISO/IEC 18004 QR SVG encoder (`src/lib/qrSvg.ts`)
- **Testing:** Node.js built-in test runner (`node --test`) with zero external test framework bloat

### Setup & Running Locally

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Edit `.env.local` and set your Google AI Studio key:
   ```env
   GEMINI_API_KEY=your_google_ai_studio_key_here
   ```
   *(Optional: set `DEMO_MODE=true` to force offline clinical simulation without an API key, or use the **"Run Offline Demo Simulation"** button directly in the UI.)*

3. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) and click **Case A**, **Case B**, or **Case C** at the top of the intake panel to test immediately.

4. **Run TypeScript checks, unit tests, and production build:**
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

---

## 5. Assumptions & Safety Guardrails Made

1. **Clinical Decision Support Only (Not Autonomous Diagnosis):**
   MediCipher formats unstructured inputs into structured ER triage summaries and SBAR scripts to accelerate human clinical review. All outputs include an explicit medical safety disclaimer requiring clinician confirmation against physical artifacts.
2. **Zero-Hallucination Illegibility Lock (`UNVERIFIED / ILLEGIBLE`):**
   If handwriting, blister imprints, or lab numbers are smudged or cut off, the pipeline blocks autocompletion and locks the field to `"UNVERIFIED / ILLEGIBLE"` with `confidence_score < 0.5` and `review_status: "NEEDS_HUMAN_REVIEW"`.
3. **Server-Side Secret Isolation:**
   `GEMINI_API_KEY` is validated strictly on the server (`src/lib/env.ts`) and never exposed via `NEXT_PUBLIC_*` variables.
4. **Defense-in-Depth PII Redaction:**
   When **"Privacy: Redact PII for ER Share"** is enabled, both the Gemini system prompt and a deterministic server-side sanitizer (`redactPiiDeep`) strip patient names, phone numbers, emails, and addresses while preserving age, sex, allergies, and vitals.
5. **Zero-Bloat Offline Demo Mode:**
   Sample emergency artifacts are generated programmatically via `< 2 KB` inline SVGs (and rasterized via HTML5 Canvas to `image/png` for live Gemini testing), keeping the repository minimal while enabling full end-to-end evaluation offline or without an API key.
