# Setup (Frontend + Backend + Neo4j)

This repo has:

- **Frontend**: Vite + React in `ui/`
- **Backend**: FastAPI app in `main_asgi.py`
- **Knowledge graph**: Neo4j (via the Python `neo4j` driver)

## Prerequisites

- **Node.js**: LTS recommended (Node 20+)
- **Python**: 3.10+ recommended
- **Neo4j**: either Docker or a local Neo4j installation

## 1) Frontend (Vite/React)

From the repo root:

```bash
cd ui
npm install
```

Create `ui/.env.local`:

```bash
VITE_API_BASE_URL=http://localhost:8000
```

Run the dev server:

```bash
npm run dev
```

Open `http://localhost:5173/`.

## 2) Backend (FastAPI)

From the repo root:

```bash
python -m venv .venv
```

Activate the venv:

- **PowerShell**:

```bash
.\.venv\Scripts\Activate.ps1
```

Install deps:

```bash
pip install -r requirements.txt
```

Run the API:

```bash
uvicorn main_asgi:app --reload --host 0.0.0.0 --port 8000
```

Health check:

- `http://localhost:8000/v1/health`

## 3) Neo4j configuration (Knowledge Graph)

The backend reads Neo4j config from:

- `configs/db_config.json` (base)
- `configs/db_config.local.json` (optional override)
- environment variables (override everything):
  - `NEO4J_URI`
  - `NEO4J_USER`
  - `NEO4J_PASSWORD`

### Important: don’t commit secrets

If your `configs/db_config.json` contains a real password, rotate it and move secrets into:

- **env vars**, or
- `configs/db_config.local.json` (and keep it out of git)

Recommended local override file (`configs/db_config.local.json`):

```json
{
  "neo4j": {
    "uri": "bolt://localhost:7687",
    "user": "neo4j",
    "password": "CHANGE_ME"
  },
  "gemini": {
    "api_key": "OPTIONAL_FOR_PDF_PARSING"
  },
  "data": {
    "directory": "law_versions/ny_2018_01/Hamza_Manual_CSV/"
  }
}
```

## Option A: Run Neo4j with Docker (recommended)

Run Neo4j:

```bash
docker run --name med-neo4j ^
  -p 7474:7474 -p 7687:7687 ^
  -e NEO4J_AUTH=neo4j/CHANGE_ME ^
  neo4j:5
```

- Neo4j Browser UI: `http://localhost:7474`
- Bolt URI (for backend): `bolt://localhost:7687`

Then set (either env vars or `configs/db_config.local.json`) to match the password you chose.

## Option B: Install Neo4j locally (no Docker)

1. Install Neo4j Desktop (or Neo4j Server).
2. Create/start a DBMS.
3. Ensure these ports are enabled:
   - `7474` (Browser UI)
   - `7687` (Bolt)
4. Set backend connection details via env vars or `configs/db_config.local.json`.

## 4) Gemini API key (only needed for PDF parsing endpoints)

Endpoints like:

- `POST /v1/pdf/parse`
- `POST /v1/cases/upload`
- `POST /v1/pdf/batch`

require a Gemini key.

Set one of:

- `GEMINI_API_KEY` environment variable, or
- `configs/db_config.local.json` → `gemini.api_key`

## 5) Common dev flow

In two terminals:

- **Terminal A (backend)**:

```bash
uvicorn main_asgi:app --reload --port 8000
```

- **Terminal B (frontend)**:

```bash
cd ui
npm run dev
```

## Troubleshooting

- **Frontend says `VITE_API_BASE_URL is not configured yet.`**
  - Ensure `ui/.env.local` exists and contains `VITE_API_BASE_URL=http://localhost:8000`
  - Restart `npm run dev` after editing env files

- **Backend can’t connect to Neo4j**
  - Confirm Neo4j is running and listening on `7687`
  - Verify credentials match (`NEO4J_USER`/`NEO4J_PASSWORD`)
  - Check `GET /v1/health` for the connection status

