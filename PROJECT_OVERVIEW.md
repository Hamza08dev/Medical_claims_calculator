# Fee Validator / Medical Bill Calculator — Project Overview

## What this project does

This project calculates an **allowed fee** for one or more billed line items (typically **CPT codes** with **units** and optionally a **billed amount**) using **New York State fee schedule data** loaded into a **Neo4j knowledge graph**.

It provides:

- A **UI** where users enter service ZIP, provider type, and CPT line items.
- A **FastAPI backend** endpoint that accepts those inputs and returns per-line allowed fees + totals.
- A **FeeEngine** (`src/calc/fee_engine.py`) that queries Neo4j for RVUs and conversion factors, then applies project-specific modifiers and “ground rules”.

## High-level architecture

- **Frontend (React/Vite)**: `ui/src/components/CalculatorForm.tsx`
  - Collects:
    - Service ZIP (5 digits)
    - Provider type (e.g. `medical`, `chiropractic`)
    - NP/PA checkbox (maps to a designation that triggers an 80% rule)
    - Multiple CPT rows: `code`, `units`, optional `billed_amount`
  - Calls the backend twice:
    - **Base Fee** (no ground rules): same request with `skip_ground_rules: true`
    - **With Modifiers** (ground rules included): `skip_ground_rules: false`
  - Backend base URL is read from `VITE_API_BASE_URL`.

- **Backend (FastAPI)**: `main_asgi.py`
  - Endpoint: `POST /v1/fees/calculate`
  - Loads configuration (Neo4j + data directory), normalizes request payload, and delegates calculation to `scripts/fee_calculator_service.py`.

- **Calculation engine**: `src/calc/fee_engine.py`
  - Core API:
    - `FeeEngine.get_fee(cpt_code, zip_code, provider_type, designation="")`
    - `FeeEngine.calculate_fees_with_explanation(line_items, zip_code, provider_type, designation="", skip_ground_rules=False)`
  - Reads ZIP→region mapping from `Zip_regions.csv` in the configured data directory.
  - Queries Neo4j for:
    - Procedure RVU
    - Region + sector conversion factor (CF)
    - Schedule membership
    - Optional PC/TC split
  - Computes:
    - Base/global fee: \( \text{fee} = \text{RVU} \times \text{conversion\_factor} \)
    - Applies modifiers/ground rules (details below)
    - Multiplies by `units` to produce per-line totals and grand total.

- **Knowledge graph (Neo4j) builder**: `src/kg/graph_builder.py` + `scripts/setup_kg.py`
  - Loads CSV fee schedule data and conversion factors into Neo4j nodes/relationships.
  - **Important**: `setup_knowledge_graph()` currently **wipes all existing Neo4j data** (`MATCH (n) DETACH DELETE n`) before rebuilding.

## Core data flow (UI → API → FeeEngine → response)

1. User enters service details and CPT lines in the UI (`CalculatorForm.tsx`).
2. UI sends JSON to `POST /v1/fees/calculate` with:
   - `zip_code`, `provider_type`
   - `designation` (UI uses `"NP/PA"` when NP/PA is checked)
   - `skip_ground_rules` (base vs modifiers tab)
   - `lines`: list of `{ code, units, billed_amount? }`
3. Backend calls `calculate_custom_fee()` (`scripts/fee_calculator_service.py`):
   - Connects to Neo4j
   - Ensures the KG exists (`ensure_kg_initialized`)
   - Instantiates `FeeEngine(driver, data_dir)`
   - Calls `calculate_fees_with_explanation(...)`
4. Response is normalized into a UI-friendly payload (see “Outputs”).

## How fees are calculated (rules implemented today)

### 1) Region selection from ZIP code

`FeeEngine` loads `Zip_regions.csv` and maps the 5-digit ZIP code into a **region** (e.g. “Region I–IV”). It then normalizes the region name against Neo4j region nodes.

### 2) Schedule selection

For a CPT code, the engine first checks which schedules it exists in:

- If it exists in **one** schedule → use it.
- If it exists in **multiple** schedules → it requires `provider_type` to match one of those schedule names (normalized to lowercase).

If no match is possible, the engine returns a structured error including the available schedules.

### 3) Base/global fee: RVU × conversion factor

From Neo4j, the engine fetches:

- `Procedure.rvu`
- `Region` → `Sector` conversion factor (relationship `HAS_CONVERSION_FACTOR`)
- The procedure’s `Sector` and chosen `Schedule`

Then:

- **global/base fee** = RVU × CF
- values are rounded to cents for output.

### 4) Designation “80% rule” (NP/PA)

The engine applies an 80% multiplier if a designation is present and **not exempt**.

- **Exempt keywords** (treated as 100%): `md`, `do`, `dc`, `dr`, `doctor` (case-insensitive, periods ignored).
- If designation is set and not exempt → **final_fee = base_fee × 0.8** and `modifier_applied` includes `PA/NP (80%)`.

The UI sets the designation to `"NP/PA"` when the NP/PA checkbox is checked.

### 5) PC/TC split (if present)

If `pc_tc_split` exists (format like `"XX/YY"`), the engine also reports:

- `professional_component_fee` (PC)
- `technical_component_fee` (TC)

This does not replace the global fee; it’s additional reporting in the result object.

### 6) “Ground rules” (only when enabled)

When `skip_ground_rules` is **false**, the engine applies:

- **SGR5 (Surgery ground rule)**:
  - For multiple surgery-sector lines: **100%** of the highest line, **50%** of the rest
- **RGR3 (Radiology ground rule)**:
  - For multiple radiology-sector lines: **100%** of the highest line, **75%** of the rest

Sector classification is based on whether the `sector` string contains:

- “surgery” / “surgical” → surgery group
- “radiology” / “imaging” → radiology group

### 7) Fallback behavior for codes not in the schedule

When a line item’s CPT code cannot be priced from the fee schedule:

- If the code starts with **`J`** and is not found → use `billed_amount` as the allowed fee and tag it `J-code billed amount`.
- For any other missing code → use `billed_amount` and tag it `Billed amount (not in fee schedule)`.

## Inputs

### Fee calculation request (API)

The UI sends (shape simplified):

```json
{
  "zip_code": "12345",
  "provider_type": "medical",
  "designation": "NP/PA",
  "is_np_pa": true,
  "skip_ground_rules": false,
  "lines": [
    { "code": "99213", "units": 1, "billed_amount": 150.0 }
  ]
}
```

### Fee schedule data directory

Configured in `configs/db_config.json` under `data.directory` (often a path under `law_versions/...`).

The engine expects at least:

- `Zip_regions.csv`
- `Section_conversion.csv`
- Procedure CSVs (many) that the KG builder loads into Neo4j

## Outputs

The backend returns a payload containing:

- `total_calculated_amount`
- `region`
- `provider_type`
- `designation`
- `line_results`: array of per-line objects including:
  - `cpt_code`
  - `calculated_fee`
  - `modifier_applied`
  - `rvu`, `conversion_factor`, `schedule` (when available)
  - `units`
  - `explanation` (simple human-readable string)

## Where to change “the rules”

- **Fee lookup logic (Neo4j query + math)**: `src/calc/fee_engine.py`
  - Region lookup, schedule selection, RVU×CF, PC/TC split, NP/PA 80% rule, ground rules.
- **API request/response shape**: `main_asgi.py` (`/v1/fees/calculate`) and `scripts/fee_calculator_service.py`
  - Validation and normalization of `provider_type`, `lines`, `skip_ground_rules`.
- **Knowledge graph schema and load rules**: `src/kg/graph_builder.py`
  - How CSVs are interpreted and turned into nodes/relationships.

## Running it (typical)

### Backend (FastAPI)

Install Python dependencies from `requirements.txt`, then run:

```bash
python main_asgi.py
```

This starts the API (default port 8000).

### Neo4j + knowledge graph

1. Start a Neo4j instance and ensure credentials are set.
2. Build the KG (this wipes and rebuilds):

```bash
python scripts/setup_kg.py
```

After that, fee calculation calls will be able to query RVU/CF data.

### Frontend (UI)

The UI expects `VITE_API_BASE_URL` to point to the backend (for example, `http://localhost:8000`), and calls:

- `POST /v1/fees/calculate`

If you don’t have a full UI build pipeline configured, there is also a minimal server:

### Simple server (legacy/dev)

`simple_server.py` serves `simple_fee_calculator.html` (if present) and exposes:

- `POST /api/calculate`

It attempts to use `FeeEngine`; otherwise falls back to mock fees.

## Security / configuration notes

- **Do not commit real secrets**: Neo4j passwords and API keys should be provided via environment variables (`NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD`, `DATA_DIR`, `GEMINI_API_KEY`) rather than hard-coded.
- **KG rebuild is destructive**: `setup_knowledge_graph()` wipes the database before loading. Use a dedicated Neo4j instance/database for this project.

## Key files (quick map)

- **API**: `main_asgi.py`
- **Fee engine**: `src/calc/fee_engine.py`
- **Service wrapper**: `scripts/fee_calculator_service.py`
- **KG build**: `src/kg/graph_builder.py`, `scripts/setup_kg.py`
- **UI form**: `ui/src/components/CalculatorForm.tsx`
- **Config**: `configs/db_config.json`
