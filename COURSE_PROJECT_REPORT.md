# Course Project Report — Structured Format

## Title Page

**Project Title**: Medical Bill Calculator & Automated Bill Extraction (Fee Validator using Knowledge Graph + LLM)  
**Course / Subject**: _[Fill: e.g., Software Engineering / Full Stack Development / AI Applications]_  
**Student(s)**: _[Fill: Name — Roll No.]_  
**Date of Submission**: _[Fill]_  
**Supervisor / Instructor**: _[Fill]_  

---

## Table of Contents

> Page numbers depend on export/print settings. Update after final formatting.

1. Executive Summary  
2. Introduction  
3. Literature Review / Related Work  
4. System Requirements and Specifications  
5. System Design  
6. Implementation  
7. Testing  
8. Results and Analysis  
9. Discussion  
10. Conclusion  
11. References  
12. Appendices  

---

## 1. Executive Summary

This project implements a **medical fee validation and billing calculator** for New York State fee schedule pricing. It allows users to input a **service ZIP code**, a **provider type** (e.g., medical/chiropractic/podiatry), and one or more **CPT/HCPCS line items** (code, units, billed amount). The system computes **allowed/validated fees** using a **Neo4j knowledge graph** that stores procedure RVUs, schedules, sectors, and region-specific conversion factors, then applies domain-specific pricing rules (e.g., NP/PA 80% rule, surgery/radiology ground rules).

In addition to manual entry, the project includes an **automated bill extraction** feature for **NF-3 and CMS-1500 PDFs**, where a **Gemini-based LLM pipeline** classifies relevant pages and extracts structured billing data (`case_extract`), which is then priced through the same FeeEngine pipeline to ensure consistent outputs. A modern **React + Vite** frontend provides the user interface, while a **FastAPI** backend exposes calculation and PDF orchestration endpoints.

---

## 2. Introduction

### 2.1 Background and Context

Medical billing often requires verifying that claimed amounts align with **jurisdiction-specific fee schedules** and rules. In New York, reimbursement may depend on:

- The **service region** (inferred from ZIP code).
- The **procedure code** (CPT/HCPCS) and its **RVU**.
- A **schedule** (medical/chiropractic/podiatry) and **sector** (e.g., surgery, radiology).
- Rule-based adjustments (e.g., NP/PA reductions, ground rules for multiple procedures).

Manual fee validation is time-consuming and error-prone, especially when claims contain many line items or arrive as multi-page PDFs (NF-3/CMS-1500).

### 2.2 Objective and Scope

**Objectives**

- Provide a UI to calculate allowed fees for multiple CPT lines quickly.
- Implement a backend pricing engine backed by a graph database to support schedule + region queries.
- Apply rule logic consistently and return a normalized response for UI rendering.
- Add automated PDF extraction using an LLM pipeline to reduce manual data entry.

**Scope**

Included:

- Manual fee calculation workflow (UI → API → Neo4j FeeEngine).
- Knowledge graph creation from CSV fee schedule data.
- Automated PDF extraction using Gemini + LangChain-based multimodal prompts.
- Two calculation modes: **base** (skip ground rules) and **with modifiers** (apply ground rules).

Not included / out of scope (current codebase state):

- Production auth/user accounts, audit trails, RBAC.
- Fine-grained CORS allowlists and production hardening.
- A full automated test suite with CI pipelines.
- Advanced OCR fallback for low-quality scans (pipeline currently uses image extraction + LLM; OCR toggle is not a core feature in the shown pipeline).

### 2.3 Problem Statement

Users need a reliable way to compute **New York fee schedule allowed amounts** for billed medical services. Existing workflows require manual lookups across region-specific rules and schedules, and manual transcription of codes from multi-page PDF bills. The problem is significant because pricing mistakes can cause reimbursement disputes, delays, and compliance risks.

### 2.4 Overview of Solution

The solution combines:

- A **knowledge graph** in Neo4j to represent procedures, schedules, sectors, and region conversion factors.
- A **FeeEngine** to compute allowed fees using Cypher queries and rule logic.
- A **FastAPI** service exposing REST endpoints for fee calculation and PDF-based automation.
- A **React/Vite** frontend to provide a usable interface for both manual entry and automated extraction flows.

---

## 3. Literature Review or Related Work

### 3.1 Fee Schedule Pricing Systems

Fee schedule pricing is commonly modeled as a rule-based computation where the allowed amount is derived from structured reference data. A typical approach is:

\[
\\text{Allowed Fee} = \\text{RVU} \\times \\text{Conversion Factor}
\]

This project follows this pattern: `FeeEngine.get_fee()` queries Neo4j for RVU and conversion factor, then multiplies and applies modifiers.

### 3.2 Knowledge Graphs in Healthcare Data Systems

Graph databases are frequently used where relationships (e.g., procedure-in-schedule, region-has-conversion-factor) are first-class. Neo4j supports property graphs and the Cypher query language, which makes it suitable for pricing lookups that require traversals and constraints (procedures, schedules, regions, sectors).

### 3.3 Web APIs for Data Validation (FastAPI)

FastAPI is a modern Python framework emphasizing type hints and automatic OpenAPI documentation. This project uses FastAPI to provide endpoints for fee calculation (`/v1/fees/calculate`) and PDF workflows (`/v1/cases/upload`, `/v1/pdf/parse`, `/v1/cases/instant-kg-calc`), enabling separation of UI and backend.

### 3.4 LLM-based Document Understanding (Gemini + LangChain)

LLMs are increasingly used for **document understanding** by converting unstructured documents (PDF pages) into structured JSON outputs. This project implements a multi-phase pipeline:

- Extract page images from PDFs.
- **Classify** pages with a lightweight Gemini model (router/classifier).
- **Extract structured fields** (ZIP/provider/designation/line items) with Gemini using a JSON-only prompt.

This approach reduces manual data entry at the cost of model latency and dependency on API keys and model availability.

### 3.5 Frontend Tooling (React + Vite + Component Primitives)

Modern web development increasingly uses fast dev servers and modular UI primitives. This project’s UI is built on React and Vite, and uses a component set built from Radix UI primitives (via shadcn-style patterns), with TanStack React Query for network mutations.

---

## 4. System Requirements and Specifications

### 4.1 Functional Requirements

- **FR1: Manual fee calculation**
  - Input: ZIP code (5-digit), provider type, designation (optional), CPT lines (code, units, billed amount).
  - Output: per-line allowed fees and total.
- **FR2: Dual calculation modes**
  - Base fee calculation (skip ground rules).
  - Modifier-inclusive calculation (apply ground rules).
- **FR3: Knowledge graph initialization**
  - Load CSV-based schedules and conversion factors into Neo4j.
- **FR4: Automated PDF extraction**
  - Upload NF-3/CMS-1500 PDF and extract structured billing lines (`case_extract`).
  - Run pricing on extracted lines and return UI-ready `kg_calc` payloads.
- **FR5: Health endpoint**
  - Provide backend health and Neo4j connectivity status.

#### 4.1.1 Key Input/Output Data Formats (from implementation)

**A) `case_extract` (LLM extraction output → FeeEngine input)**

```json
{
  "service_region_zip": "11795",
  "provider_type": "medical",
  "designation": "Dr. Example, MD",
  "lines": [
    { "code": "99214", "units": 1, "billed_amount": 127.41 },
    { "code": "97035", "units": 2, "billed_amount": 80.0 }
  ]
}
```

**B) `kg_calc` / UI results payload (FeeEngine output normalized for the frontend table)**

```json
{
  "total_calculated_amount": 207.41,
  "region": "Region I",
  "provider_type": "medical",
  "designation": "NP/PA",
  "line_results": [
    {
      "cpt_code": "99214",
      "calculated_fee": 127.41,
      "modifier_applied": "PA/NP (80%)",
      "rvu": 1.23,
      "conversion_factor": 45.67,
      "schedule": "medical",
      "units": 1,
      "explanation": "Fee calculated for CPT 99214: $127.41"
    }
  ]
}
```

### 4.2 Non-functional Requirements

- **Performance**: Manual calculations should return quickly (single-digit seconds under normal conditions). PDF extraction latency depends on LLM calls and can be higher.
- **Usability**: UI must support multiple CPT rows, show errors clearly, and present results in a readable table.
- **Reliability**: Backend must validate inputs and return structured error messages.
- **Maintainability**: Separate modules for KG setup, fee engine, API orchestration, and UI.
- **Security**: Credentials (Neo4j password, Gemini API key) must not be committed; runtime should support environment-variable overrides.

### 4.3 Software and Hardware Requirements

**Software**

- Python 3.10+ (project has been run with Python 3.12 on Windows in local dev).
- Node.js (Vite recommends Node 20+ for current versions).
- Neo4j DBMS (local desktop install or Docker).
- Optional: Docker Desktop (for Neo4j container workflow).

**Python libraries (key)**

- FastAPI, Uvicorn, Pydantic, python-dotenv
- Neo4j Python driver
- pandas/numpy for CSV processing
- pypdf + PyMuPDF + Pillow for PDF page extraction
- google-generativeai + langchain-google-genai for Gemini model access

**Hardware**

- Standard developer machine (8GB+ RAM recommended).
- For large PDFs / many pages: more RAM and a stable network connection improve reliability.

---

## 5. System Design

### 5.1 Architecture Diagram (High-level)

**Client–Server architecture**:

- **Frontend** (React/Vite) calls the **Backend API** (FastAPI).
- Backend accesses **Neo4j** for fee schedule computation.
- For PDF automation, backend calls **Gemini** (LLM API) and then computes fees via the same FeeEngine/Neo4j pipeline.

(Diagrams intentionally omitted as requested; this section describes architecture in text.)

### 5.2 Detailed Design

#### 5.2.1 Modules and Components

**Frontend (`ui/`)**

- `ui/src/components/CalculatorForm.tsx`
  - Manual entry form
  - Calls `POST /v1/fees/calculate` twice (base vs modifiers)
  - Requires `VITE_API_BASE_URL`
- `ui/src/components/ComingSoonCard.tsx`
  - Automated extraction UI:
    - Upload PDF → `POST /v1/cases/upload`
    - Case number → `POST /v1/cases/instant-kg-calc`
  - Renders results via shared components (e.g., `ResultsTable`)

**Backend**

- `main_asgi.py` (FastAPI app)
  - `/v1/fees/calculate`: pricing endpoint
  - `/v1/cases/upload`: upload orchestration (PDF → extract → calculate)
  - `/v1/cases/instant-kg-calc`: case-number orchestration (find PDF → extract → calculate)
  - `/v1/pdf/parse`: parse-only endpoint
  - `/v1/health`: health + Neo4j connectivity check
- `scripts/fee_calculator_service.py`
  - `calculate_custom_fee(cfg, payload)`:
    - connect to Neo4j, ensure KG initialized, run FeeEngine
- `src/calc/fee_engine.py`
  - Core pricing logic; queries Neo4j and applies rules.

**PDF extraction pipeline**

- `scripts/pdf_parser_pipeline.py`
  - Extracts page images with PyMuPDF.
  - Classifies pages (router/classifier) using Gemini Flash.
  - Extracts structured JSON using Gemini Flash/Pro depending on page count.
- `scripts/pdf_parser_pipeline_multithreaded.py`
  - Batch/parallel variant for multiple PDFs (thread pool).

**Knowledge graph builder**

- `src/kg/graph_builder.py`
  - `setup_knowledge_graph(driver, data_dir)` loads CSVs:
    - conversion factors (`Section_conversion.csv`)
    - procedures from schedule/sector CSVs
  - Creates nodes and relationships in Neo4j.
  - Note: current implementation **wipes existing DB data** before rebuild.

#### 5.2.2 Database Design (Neo4j Property Graph)

Core labels (nodes):

- `Procedure { code, rvu, pc_tc_split? }`
- `Region { name }` (Region I–IV)
- `Sector { name }`
- `Schedule { name }`

Core relationships:

- `(Procedure)-[:BELONGS_TO]->(Sector)`
- `(Procedure)-[:IN_SCHEDULE]->(Schedule)`
- `(Region)-[:HAS_CONVERSION_FACTOR { schedule, value }]->(Sector)`

This structure supports queries like:

- Given CPT code, provider type (schedule), and region, find RVU and conversion factor for the correct sector.

#### 5.2.3 User Interface Design

Manual calculator UI:

- Inputs: ZIP, provider type, NP/PA checkbox (maps to designation), CPT rows (code/units/billed).
- Output: total and per-line result table with modifiers and provenance.

Automated extraction UI:

- Inputs: PDF upload or case number.
- Output: extracted `case_extract` + `kg_calc` results displayed in the same result components.

(Wireframes omitted as requested.)

#### 5.2.4 Data Flow / Sequence (Text)

**Manual fee calculation**

1. User fills form in `CalculatorForm`.
2. UI sends JSON to `POST /v1/fees/calculate`.
3. Backend loads config, normalizes payload.
4. Backend connects to Neo4j and ensures KG exists.
5. FeeEngine computes per-line fees and applies rules.
6. Backend returns normalized `kg_calc` payload.
7. UI renders totals and line table.

**Automated PDF workflow**

1. User uploads PDF in `ComingSoonCard`.
2. UI sends multipart form data to `POST /v1/cases/upload`.
3. Backend saves temp file and runs `PDFParserPipeline.process_pdf(...)`.
4. Parser:
   - classifies relevant bill pages
   - extracts structured JSON (`service_region_zip`, `provider_type`, `designation`, `lines[]`)
5. Backend normalizes extraction into `case_extract`.
6. Backend runs FeeEngine calculation twice (base + modifiers).
7. UI renders results.

#### 5.2.5 Data Contracts (used across UI and backend)

The project uses two core JSON contracts to keep the automated and manual workflows consistent:

- **`case_extract`**: a normalized extraction result (typically from the Gemini pipeline) that becomes the input to the pricing engine.
- **`kg_calc`**: a UI-ready output format that renders directly in the existing results table.

**`case_extract` example**

```json
{
  "service_region_zip": "11795",
  "provider_type": "chiropractic",
  "designation": "DC",
  "lines": [{ "code": "98940", "units": 1, "billed_amount": 200.0 }]
}
```

**`kg_calc` example**

```json
{
  "total_calculated_amount": 123.45,
  "region": "Region II",
  "provider_type": "chiropractic",
  "designation": "DC",
  "line_results": [
    {
      "cpt_code": "98940",
      "calculated_fee": 123.45,
      "modifier_applied": "",
      "rvu": 0.75,
      "conversion_factor": 164.6,
      "schedule": "chiropractic",
      "units": 1,
      "explanation": "Fee calculated for CPT 98940: $123.45"
    }
  ]
}
```

---

## 6. Implementation

### 6.1 Technologies Used

- **Backend**: Python, FastAPI, Uvicorn, Pydantic
- **Graph DB**: Neo4j (Cypher queries via Neo4j Python driver)
- **Data processing**: pandas/numpy
- **PDF processing**: pypdf (text scan), PyMuPDF + Pillow (page-to-image)
- **LLM extraction**: Google Gemini models via `google-generativeai` and `langchain-google-genai`
- **Frontend**: React + TypeScript + Vite
- **UI components**: Radix UI primitives + utility-first styling (Tailwind) and shadcn-style components
- **Client networking**: TanStack React Query

### 6.2 Code Structure (Repository Organization)

- `main_asgi.py`: FastAPI app + endpoints
- `configs/`: configuration JSON/YAML
- `law_versions/`: fee schedule CSV datasets
- `src/`
  - `src/calc/fee_engine.py`: Neo4j pricing + rule logic
  - `src/kg/graph_builder.py`: KG creation from CSV
  - (additional ingestion/userdoc modules for parsing and normalization)
- `scripts/`
  - `fee_calculator_service.py`: orchestration into FeeEngine
  - `batch_calc_case_extracts.py`: batch processing `case_extract_*.json` → `kg_calc_*.json`
  - `pdf_parser_pipeline.py`: LLM-based PDF extraction pipeline
- `ui/`
  - React/Vite frontend with components and pages

### 6.2.1 API Request Payload (manual calculator)

The manual calculator UI posts to `POST /v1/fees/calculate` with a payload similar to:

```json
{
  "zip_code": "11795",
  "provider_type": "medical",
  "designation": "NP/PA",
  "is_np_pa": true,
  "skip_ground_rules": false,
  "lines": [
    { "code": "99214", "units": 1, "billed_amount": 150.0 },
    { "code": "97035", "units": 2, "billed_amount": 80.0 }
  ]
}
```

### 6.3 Algorithms and Key Components

#### 6.3.1 Fee calculation algorithm (FeeEngine)

1. **Region selection**: ZIP → region mapping using `Zip_regions.csv`.
2. **Schedule selection**: determine which schedule the procedure belongs to; disambiguate using `provider_type`.
3. **Core computation**: \(fee = RVU \\times conversion\\_factor\)
4. **Rule adjustments**:
   - NP/PA 80% reduction unless designation is exempt (md/do/dc/dr/doctor).
   - Ground rules (when enabled):
     - Surgery SGR5: 100% highest, 50% the rest.
     - Radiology RGR3: 100% highest, 75% the rest.
   - Missing code handling:
     - fallback to billed amount (special-case J-codes).

#### 6.3.2 Knowledge graph build algorithm

- Load conversion factor table into `(Region)-[:HAS_CONVERSION_FACTOR]->(Sector)` edges.
- Load each procedure CSV and merge procedures by `code`, attach:
  - RVU, PC/TC split
  - schedule membership
  - sector membership

#### 6.3.3 PDF classification + extraction algorithm (Gemini)

- Extract page images and classify each page into:
  - `HEALTH_INSURANCE_FORM` (CMS-1500)
  - `NF3_FORM`
  - `SECTION_END`
  - `JUNK`
- Collect consecutive pages for the detected form type, then extract:
  - ZIP, provider type, designation, and all CPT lines across provided pages
- Output is constrained to JSON-only responses for reliable parsing.

### 6.4 Challenges and Solutions (Based on the Project + Codebase)

- **Credential management**
  - Challenge: Neo4j and Gemini API require secrets.
  - Solution: configuration supports environment-variable overrides (`NEO4J_*`, `GEMINI_API_KEY`, `DATA_DIR`).
- **Consistency between manual and automated flows**
  - Challenge: Automated extraction must match the manual calculator output contract.
  - Solution: both flows use the same FeeEngine and normalize to `kg_calc` structures consumed by the UI.
- **Multi-page PDF handling**
  - Challenge: Bills span multiple pages and include irrelevant sections.
  - Solution: router/classifier detects contiguous relevant bill pages and stops at section boundaries.

---

## 7. Testing

### 7.1 Testing Methodology

Current testing is primarily **manual and integration-style**, including:

- API-level testing via FastAPI docs (`/docs`) and curl/Postman.
- UI-level testing through browser interaction.
- Neo4j connectivity testing via `/v1/health`.

No dedicated automated unit test suite is present in the repository at the time of this report.

### 7.2 Test Cases and Results (Sample)

| Test Case ID | Feature | Input | Expected Output | Actual Outcome (Observed) |
|---|---|---|---|---|
| TC-01 | Health check | `GET /v1/health` | status ok + Neo4j connectivity status | Works when Neo4j creds are correct |
| TC-02 | Manual calc | ZIP + provider + CPT lines | totals + `line_results[]` | Works; UI renders table |
| TC-03 | Ground rules toggle | same payload with `skip_ground_rules` true/false | base vs modified results differ | Works; UI displays two modes |
| TC-04 | PDF upload | NF-3/CMS-1500 PDF | extracted `case_extract` + `kg_calc_*` | Works when Gemini key configured |
| TC-05 | Invalid inputs | bad ZIP or empty lines | 4xx with error detail | Backend validates and errors |

### 7.3 Bug Reports and Fixes (Example Categories)

- Missing runtime dependency for multipart form data (`python-multipart`) can prevent FastAPI from mounting file upload endpoints.
- Frontend build configuration issues (missing `index.html`, Tailwind config mismatches) can cause missing UI styling.

(Specific bug logs can be appended in the Appendix if required.)

---

## 8. Results and Analysis

### 8.1 Key Outcomes

- Implemented a working **manual fee calculator** using a Neo4j-backed pricing engine.
- Produced consistent `kg_calc` outputs with per-line provenance (RVU, conversion factor, schedule, modifiers).
- Implemented an **automated extraction pathway** for PDFs using a Gemini-based pipeline that returns UI-ready results.

### 8.2 Performance Metrics (Qualitative)

- Manual fee calculation latency depends mainly on Neo4j query time and number of line items; expected to be fast for typical usage.
- Automated extraction latency depends on:
  - number of pages extracted as images
  - LLM request round trips
  - model choice (Flash vs Pro based on page count)

### 8.3 Screenshots

Include screenshots of:

- Manual calculator UI (inputs and results)
- Automated extraction UI (PDF upload + extracted results)
- Neo4j Browser showing the KG schema
- FastAPI docs page showing endpoints

---

## 9. Discussion

### 9.1 Limitations

- **Dependency on external services**: Automated extraction requires a Gemini API key and network availability.
- **LLM variability**: Extraction quality can vary with document quality and form variations.
- **KG rebuild behavior**: Knowledge graph setup currently wipes existing data before rebuild; not suitable for shared/prod DB without safeguards.
- **Limited automated testing**: Lack of unit/integration tests increases regression risk.
- **Secrets in config risk**: If `configs/db_config.json` contains real credentials, it is a security risk if committed/shared.

### 9.2 Future Enhancements

- Add automated tests:
  - unit tests for FeeEngine rules (NP/PA, ground rules, schedule selection)
  - integration tests for API endpoints
- Improve PDF pipeline robustness:
  - optional OCR fallback for scanned PDFs
  - better page grouping for non-contiguous bill pages
- Production readiness:
  - restrict CORS
  - add authentication and rate limiting
  - secret management via `.env` + ignored local config
- UX enhancements:
  - better validation hints
  - export results to PDF/CSV
  - show extracted fields with confidence/traceability

---

## 10. Conclusion

This project delivers a full-stack system for validating medical billing line items against New York fee schedule data. By combining a **Neo4j knowledge graph** with a rule-aware **FeeEngine**, the system provides explainable, repeatable fee calculations. The addition of a Gemini-based document understanding pipeline extends the system to automated PDF workflows, reducing manual effort and aligning extracted data to the same pricing rules used for manual entry. Overall, the solution addresses the initial need for faster, more reliable fee validation, and establishes a foundation for further improvements in testing, robustness, and production hardening.

---

## 11. References (suggested: IEEE or APA)

> Replace access dates with your submission date if required by your course.

1. FastAPI Documentation, `https://fastapi.tiangolo.com/` (accessed 2026).  
2. Neo4j Python Driver Documentation, `https://neo4j.com/docs/api/python-driver/current/` (accessed 2026).  
3. Neo4j Bolt Protocol Documentation, `https://neo4j.com/docs/bolt/current/` (accessed 2026).  
4. Vite Documentation, `https://vite.dev/guide/` (accessed 2026).  
5. Google Gemini API Documentation, `https://ai.google.dev/gemini-api/docs` (accessed 2026).  
6. Google Gen AI Python SDK Docs, `https://googleapis.github.io/python-genai/` (accessed 2026).  
7. LangChain `ChatGoogleGenerativeAI` Reference, `https://reference.langchain.com/python/integrations/langchain_google_genai/ChatGoogleGenerativeAI/` (accessed 2026).  
8. TanStack React Query Documentation, `https://tanstack.com/query/latest/docs/framework/react/overview` (accessed 2026).  
9. Radix UI Primitives Documentation, `https://www.radix-ui.com/primitives/docs/overview/introduction` (accessed 2026).  
10. Tailwind CSS Documentation, `https://tailwindcss.com/docs` (accessed 2026).  

---

## 12. Appendices (if necessary)

### Appendix A — API Endpoints (from code)

- `POST /v1/fees/calculate` — fee calculation from manual inputs  
- `POST /v1/cases/upload` — upload PDF → extract → calculate  
- `POST /v1/cases/instant-kg-calc` — case number → locate PDF → extract → calculate  
- `POST /v1/pdf/parse` — parse PDF only (structured extraction)  
- `GET /v1/health` — health + Neo4j connectivity  

### Appendix B — Key Data Contracts

**Manual/automated calculation output (`kg_calc`-like)**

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

**Extraction output (`case_extract`-like)**

```json
{
  "service_region_zip": "11795",
  "provider_type": "medical",
  "designation": "Dr. Example, MD",
  "lines": [{ "code": "99214", "units": 1, "billed_amount": 127.41 }]
}
```

