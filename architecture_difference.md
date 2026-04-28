# SYSTEM GAP DOCUMENT — UI vs ARBS PIPELINE INTEGRATION

## 1. Purpose

This document explains the difference between:

1. Current UI-based Fee Calculator (PROJECT_OVERVIEW)
2. ARBS Fee Schedule System (Full CLI + Parsing + KG pipeline)

It defines what is missing and what needs to be built to support:

PDF Upload → Parsing → Fee Calculation → UI Output

---

## 2. High-Level Comparison

| Feature | UI Project (Current) | ARBS System |
|--------|---------------------|-------------|
| Input | Manual form | PDF |
| Interface | React UI | CLI / API |
| Parsing | ❌ None | ✅ LLM-based |
| Pipeline | Partial | Full |
| Automation | ❌ | ✅ |
| Output | Fee results | case_extract.json + kg_calc.json |
| Entry Point | /v1/fees/calculate | /v1/cases/instant-kg-calc |

---

## 3. Current UI System

### What it does

- Takes:
  - ZIP
  - Provider type
  - CPT codes + units
- Calls:
  POST /v1/fees/calculate
- Runs FeeEngine directly

### Flow

UI → API → FeeEngine → Neo4j → Response

### Limitation

- No PDF support
- No automatic CPT extraction
- Fully manual

---

## 4. ARBS System

### Full Flow

PDF → Parser → case_extract.json → FeeEngine → kg_calc.json

---

### Parser Pipeline

Steps:

1. Keyword filtering ("IV")
2. Page classification (Gemini Flash)
3. Structured extraction (Gemini Flash / Pro)

### Output

case_extract.json:

{
  "service_region_zip": "11795",
  "provider_type": "medical",
  "designation": "MD",
  "lines": [
    { "code": "99214", "units": 1, "billed_amount": 127.41 }
  ]
}

---

### Fee Engine

- Uses Neo4j
- Computes:
  Fee = RVU × Conversion Factor
- Applies:
  - 80% NP/PA rule
  - Ground rules (SGR5, RGR3)

---

### API Flow

POST /v1/cases/instant-kg-calc
→ locate PDF
→ parse
→ calculate
→ return result

---

## 5. Core Difference

Missing layer in UI system:

DOCUMENT PARSER PIPELINE

| Stage | UI | ARBS |
|------|----|------|
| Input | JSON | PDF |
| Parsing | ❌ | ✅ |
| Intermediate | ❌ | case_extract.json |
| Calculation | ✅ | ✅ |

---

## 6. What Already Exists

### UI Project

- FeeEngine (complete)
- FastAPI endpoint
- React UI

### ARBS

- PDFParserPipeline
- case_extract.json format
- kg_calc.json format
- Full pipeline logic

---

## 7. What is Missing

### 1. No file upload in UI
### 2. No parsing endpoint
### 3. No orchestration layer

Current:

UI → FeeEngine

Required:

UI → Upload → Parser → FeeEngine

---

## 8. Target Architecture

Frontend:
Upload PDF

↓

Backend:
POST /v1/cases/upload

↓

Parser:
PDF → case_extract.json

↓

Fee Engine:
case_extract → kg_calc.json

↓

Response:
Return results

---

## 9. Required Features

### Frontend

- File upload input
- Submit button
- Result viewer

---

### Backend

New endpoint:

POST /v1/cases/upload

Steps:

1. Accept PDF
2. Store temporarily
3. Run parser
4. Generate case_extract.json
5. Call FeeEngine
6. Return:

{
  "case_extract": {...},
  "kg_calc": {...}
}

---

### Parser Integration

- Reuse existing ARBS parser
- Do NOT rebuild
- Plug into backend flow

---

## 10. Data Contract

### Input to FeeEngine

case_extract.json:

{
  "service_region_zip": "...",
  "provider_type": "...",
  "designation": "...",
  "lines": [...]
}

This already matches existing fee engine input.

---

## 11. Implementation Plan

1. Add upload API
2. Integrate parser pipeline
3. Normalize output → case_extract.json
4. Call FeeEngine
5. Return combined response

---

## 12. Key Insight

This is NOT a new system.

It is integration of:

- Parser (ARBS)
- FeeEngine (UI project)

Combine:

[Understanding Layer] + [Execution Layer]

---

## 13. Final Summary

Current:

UI → FeeEngine

Target:

UI → PDF Upload → Parser → case_extract → FeeEngine → kg_calc → UI