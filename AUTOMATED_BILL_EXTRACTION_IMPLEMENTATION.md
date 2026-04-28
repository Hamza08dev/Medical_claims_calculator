# Automated Bill Extraction (PDF Upload) — Implementation Guide

## Goal

Add the missing “automation layer” described in `architecture_difference.md` to the website:

**UI → PDF Upload → LLM Parser → `case_extract` → FeeEngine → `kg_calc` → UI table**

The output must be rendered **the same way the manual form works today**, i.e. produce the same **`line_results` table shape** and show totals, region, provider type, designation.

This document is a build plan/spec for implementing the “Coming Soon: Automated Bill Extraction” section (`ui/src/components/ComingSoonCard.tsx`) so it becomes functional.

## Current state (what already exists in this repo)

- **Manual fee calculator UI**
  - `ui/src/components/CalculatorForm.tsx` posts to `POST /v1/fees/calculate`.
  - It expects a response shape like:
    - `total_calculated_amount`
    - `line_results[]`
    - `region`, `provider_type`, `designation`
  - It uses `ui/src/components/ResultsTable.tsx` to render `line_results`.

- **Fee calculation service**
  - `POST /v1/fees/calculate` in `main_asgi.py`
  - Uses `scripts/fee_calculator_service.py::calculate_custom_fee()` → `src/calc/fee_engine.py`

- **LLM-based PDF parsing already exists**
  - `POST /v1/pdf/parse` in `main_asgi.py`
  - Uses `_process_pdf(...)` which relies on an **LLM (Gemini)** and returns a structured extraction payload (case-like object).
  - Requires `GEMINI_API_KEY` (or `configs/db_config.json` → `gemini.api_key`) to be set.

- **Instant “case number” orchestration already exists**
  - `POST /v1/cases/instant-kg-calc` in `main_asgi.py`
  - Locates a case PDF, parses it, then calculates fees and returns results.

## What’s missing (per `architecture_difference.md`)

For the website, we need:

- **A real file upload UI** (instead of disabled buttons).
- **A backend endpoint that accepts an uploaded PDF** and returns:
  - `case_extract` (normalized to the expected contract)
  - `kg_calc` (in the same JSON/table format used by the manual calculator)
- **A UI results view** that reuses the existing totals card + `ResultsTable` rendering.

## Non-negotiable requirement: extraction is done by an LLM

This feature is explicitly **LLM-driven extraction**, not regex/heuristics OCR:

- **Source of truth**: the existing parser pipeline invoked by `_process_pdf(...)` (Gemini-based).
- **Configuration**:
  - Backend must have `GEMINI_API_KEY` available (recommended via environment variable).
  - If the key is missing, the API should return a clear `500` error and the UI should display an actionable message.
- **Output contract**:
  - The LLM output must be normalized into `case_extract` (see below) and then priced using the existing FeeEngine so we keep the same fee logic and `kg_calc` format.

## Target user experience

Inside the “Coming Soon: Automated Bill Extraction” card:

- **Upload NF-3 / CMS-1500 (PDF)**:
  - Select PDF → click “Extract & Calculate”
  - Show progress: “Uploading…”, “Parsing…”, “Calculating…”
  - Show results:
    - Total allowed amount
    - Region / provider type / designation
    - Detailed breakdown table (same as manual form)
    - Optionally: show extracted `case_extract` JSON in an expandable panel for transparency/debugging

- **Process Case Number**:
  - Input 8-digit case number → click “Process”
  - Use the existing `/v1/cases/instant-kg-calc`
  - Render output using the same table pipeline

## Data contracts

### A) `case_extract` (input to FeeEngine)

The “parser output” must be normalized to this exact structure (from `architecture_difference.md`):

```json
{
  "service_region_zip": "11795",
  "provider_type": "medical",
  "designation": "MD",
  "lines": [
    { "code": "99214", "units": 1, "billed_amount": 127.41 }
  ]
}
```

### B) `kg_calc` (UI table output)

The UI already renders this structure:

```json
{
  "total_calculated_amount": 123.45,
  "region": "Region I",
  "provider_type": "medical",
  "designation": "NP/PA",
  "line_results": [
    {
      "cpt_code": "99214",
      "calculated_fee": 127.41,
      "modifier_applied": "PA/NP (80%), SGR5 (50%)",
      "rvu": 1.23,
      "conversion_factor": 45.67,
      "schedule": "medical",
      "units": 1,
      "explanation": "Fee calculated for CPT 99214: $127.41"
    }
  ]
}
```

**Requirement:** the automated flow must produce **this exact `kg_calc` shape** so the UI can plug it into `ResultsTable.tsx` without special cases.

## Backend implementation

### 1) Add a new orchestration endpoint: `POST /v1/cases/upload`

Create an endpoint in `main_asgi.py`:

- **Route:** `POST /v1/cases/upload`
- **Input:** `multipart/form-data` with:
  - `file` (required, PDF)
  - optional fields (if parser can’t infer reliably):
    - `provider_type` override
    - `designation` override
- **Output:**

```json
{
  "case_extract": { ... },
  "kg_calc": { ... } 
}
```

### 2) Reuse the existing parser function

Inside the endpoint:

- Validate `.pdf`
- Store to a temp path (same pattern as `POST /v1/pdf/parse`)
- Call existing **LLM parser** function (currently `_process_pdf(...)`), which uses Gemini.
- If the Gemini API key is not configured, fail fast with a clear error (don’t silently fall back to “best effort” parsing).

### 3) Normalize parser output → `case_extract`

The parser output may include extra fields (e.g., `form_detection`). Implement a normalization function:

- Ensure keys exist and are strings:
  - `service_region_zip` (5 digits as string)
  - `provider_type` (lowercased to match FeeEngine schedules when needed)
  - `designation` (string)
- Ensure `lines[]` contains:
  - `code` (string)
  - `units` (int ≥ 1; default 1)
  - `billed_amount` (float; default 0.0)

If the parser fails to detect a form, return `422` with a useful message (mirrors `instant-kg-calc`).

### 4) Compute fees from `case_extract` and return `kg_calc`

Use the same computation pathway as the manual calculator to keep output consistent:

- Convert `case_extract` into the existing `calculate_custom_fee()` input:
  - `zip_code` ← `service_region_zip`
  - `lines` stays `[{code, units, billed_amount}]`
  - `provider_type`, `designation`
  - Decide whether to calculate:
    - base-only, or
    - both “base” and “with modifiers”

**Recommended response** (matches the UI’s current two-tab behavior):

```json
{
  "case_extract": { ... },
  "kg_calc_base": { ... },      
  "kg_calc_modifiers": { ... }  
}
```

This allows the UI to display “Base Fee” vs “With Modifiers” just like the manual form.

If you want to keep it minimal, return only one:

- `kg_calc` (with ground rules included)

But the UI already uses a two-call approach, so returning both is cleaner and faster for the user.

### 5) Case number flow (no upload)

No new backend work is strictly required because `POST /v1/cases/instant-kg-calc` already exists.

However, ensure it returns (or can be adapted to return) the same `kg_calc` object shape that the UI expects:

- If it returns `{ case_number, source_pdf, kg_calc }` then the UI should read `response.kg_calc` and feed it to the same table component.

## Frontend implementation

### 1) Turn `ComingSoonCard.tsx` into a working component

Replace the disabled buttons with a small workflow UI:

- **Upload section**
  - `<input type="file" accept="application/pdf" />`
  - “Extract & Calculate” button
  - Progress / error message area
  - Results area:
    - total card + details card (reuse the same visual patterns as `CalculatorForm.tsx`)
    - `ResultsTable` using `kg_calc.line_results`
    - optional accordion for `case_extract`

- **Case number section**
  - Text input (8 digits)
  - “Process Case Number” button
  - Render results same as upload

### 2) API calls

Use the same `VITE_API_BASE_URL` logic as `CalculatorForm.tsx`.

- Upload:
  - `POST ${baseUrl}/v1/cases/upload`
  - Body: `FormData` with `file`
- Case number:
  - `POST ${baseUrl}/v1/cases/instant-kg-calc`
  - Body: JSON `{ "case_number": "12345678" }`

### 3) Reuse the existing results rendering

Define a local state type compatible with existing components:

- `kgCalcBase` and `kgCalcModifiers` should match the `CalculatorResponse` shape currently used by `CalculatorForm.tsx`:
  - `total_calculated_amount`, `line_results`, `region`, `provider_type`, `designation`

Then reuse:

- `ResultsTable` (`ui/src/components/ResultsTable.tsx`) to render `line_results`.

## Error handling requirements

- **Parser errors**:
  - If PDF form is not detected: show a user-friendly message and optionally display raw parser metadata.
- **Missing ZIP/provider type**:
  - If parser cannot infer required fields, the endpoint should return `422` with details and the UI should prompt for overrides.
- **Neo4j unavailable / KG not initialized**:
  - Return `500` with guidance; UI should show a single actionable error.

## Step-by-step implementation checklist (recommended order)

1. **Backend**
   - Add `POST /v1/cases/upload` (upload → `_process_pdf` → normalize → calculate → response).
   - Ensure response returns **`kg_calc` in the same `line_results` format** as `/v1/fees/calculate`.
2. **Frontend**
   - Update `ComingSoonCard.tsx` to include file input + submit, and case number input + submit.
   - Render results using `ResultsTable`.
3. **Polish**
   - Add loading states and clear/reset controls.
   - Optionally expose a “download JSON” button for `case_extract` and `kg_calc`.

## Notes / constraints

- The backend already contains endpoints for parsing (`/v1/pdf/parse`) and for a case-number orchestration (`/v1/cases/instant-kg-calc`). The missing piece for the website is primarily the **upload orchestration endpoint** and the **UI wiring**.
- Keep the output in the existing “calculator” shape so the table rendering remains shared and consistent.

