# InsightFlow AI v3
Independent AI engineering portfolio project: React + TypeScript business analytics, natural-language-to-SQL and document intelligence.

## Run the prebuilt project (Windows, macOS or Linux)
1. Extract the ZIP. In VS Code choose File → Open Folder and select the inner **InsightFlow-AI** folder containing server.py and requirements.txt.
2. Open Terminal → New Terminal. Stop an older running InsightFlow server with Ctrl+C first.
3. Run:
   ```bash
   python -m pip install -r requirements.txt
   python -m uvicorn server:app --port 8000
   ```
4. Open http://127.0.0.1:8000. No API key, paid service or Node installation is needed to run the included production build.

## Try the features
- Overview: synthetic retail data, measures, groups, filters, trend charts and insights.
- Data workspace: import CSV or normal XLSX, remove exact duplicates and blank rows, preserve missing values, search and export cleaned CSV.
- Ask your data: verified totals, averages, record counts and group comparisons.
- SQL lab: ask “Which region has the highest revenue?” The local Python backend executes generated SELECT SQL on a temporary read-only SQLite database. Results and SQL are displayed. The hosted static demo calculates results locally and labels SQL as preview.
- Document AI: load the sample handbook, ask “What is the return period?” or upload a TXT/Markdown document. Text-based PDF upload works via the Python server (5 MB, 50 pages max). Relevant overlapping passages are ranked with BM25. Retrieval-only mode shows passages; it does not pretend to generate an answer.
- Reports: print or export a report from selected data.

## Offline query accuracy update
Offline planning is intentionally strict. Questions resolve against actual dataset columns, not the dashboard's current metric as a fallback. Both Ask your data and SQL lab use the same plan, including its aggregation, monthly grouping, requested limit and optional filter. The browser and SQLite implementations are checked against the same fixture and SQL output.

Try these questions with the retail sample:
- What is the total revenue in North?
- What is total revenue excluding South?
- What is the total salary? (Refuses: no salary column.)
- What is the average profit by category?
- Which month has the highest revenue?
- Top 3 products by revenue
- How many regions are there?

Exact categorical inclusion/exclusion filters can be unqualified if the value occurs in only one categorical field, or qualified (e.g. “total revenue where Region is North”). A question is evaluated within the current dashboard selection. Missing numeric values are excluded from aggregation; missing groups are excluded from group rankings, distinct counts and breakdowns. Missing values in the filtered category are excluded from both inclusion and exclusion because the category is unknown. Monthly totals use year-month buckets (not just month names); if multiple date columns could mean “month”, the parser abstains. Rankings use aggregate totals unless another aggregate is specified; ties are sorted by group name. Date-grouped summaries are chronological; date rankings still sort by value. Group summaries show all matching non-missing groups, not just the first ten. Complex predicates, missing or ambiguous fields, and unsupported phrasing return an explicit unable-to-answer message rather than a substitute result.

CSV supports comma, semicolon and tab separators. Quote comma-containing values in comma-separated files (e.g. "1,200"). Conventional thousands separators and currency prefixes such as $100 are parsed when the column is consistently numeric; mixed currency symbols, ambiguous decimal commas and identifiers remain text. There is no currency conversion. Document retrieval normalizes return/returns/returned/returning consistently in browser and Python, and still displays the source passage rather than inventing a generated answer.

Regression tests cover the ten reported problems and additional cases (ambiguity, absent categories, selected subsets, tie order, invalid limits, mixed currency, and SQL quoting). Python parity tests invoke Node to run real browser logic against the FastAPI SQLite endpoint; use Node 24 (as in CI) to run the complete suite.

## Model refresh feedback update

Click **Refresh model list** in AI evaluation to request a fresh local backend/catalog status. The button shows a loading state and disables repeat clicks while the request is running. Completion shows the number of models found even when the list is unchanged, distinguishes an empty catalog from an unavailable Ollama service, and displays the last checked time. Available unsaved model selections are preserved on refresh. A backend failure shows a retry button; the app does not report a successful refresh for failed or timed-out requests.

The status helper has automated tests for successful, empty, unavailable, malformed and timed-out responses, plus selection preservation. An optional browser smoke script is included at `tests/model_refresh_browser.py` (requires Playwright and a working Chromium). It uses mocked status responses; it does not test real model inference. The live planner also includes the count-recovery update below.

## Filter protection and Indian numbers

The offline parser handles short exact-filter questions such as "North revenue", "Revenue from North" and "Revenue of Electronics". Unknown or ambiguous conditions are refused instead of forwarding an unfiltered question to the model. The CSV reader accepts conventional and Indian comma grouping, including 1,00,000, while ambiguous decimal commas remain text.

For model planning, the browser supplies a required projection of the complete cleaned dataset containing every categorical column in every row. The local backend derives the category values itself, rejects missing/empty or structurally incomplete context, and blocks category mentions and common unresolved filter wording before calling Ollama. Neither the categorical rows nor their values are sent to the model. The offline parser still handles supported filtered requests, and SQLite validates and executes the resulting plans. This is a client-supplied dataset contract, not proof that an intentionally dishonest API caller has submitted all its actual data. Exact-filter rules are conservative and the LLM cannot be guaranteed to interpret every natural-language question.

## Live planner reliability and record-count recovery

This revision retains the offline regression fixes and improves the live Ollama query planner. It asks Ollama for structured JSON using a schema restricted to supported operations and exact dataset columns. It uses examples, accepts a single JSON code fence, retries an invalid plan using a fresh operation-only model request, and validates the final plan before SQL execution. If the model selects row count, that operation-only reply is already a complete plan; other operations receive an additional model request limited to their relevant fields. Distinct counts still require a grouping column. Failed or unsupported responses are never converted into a passing live check. Unsupported answers remain unsupported; a failed model is never counted as an offline success in the live evaluation.

Recognized questions use the deterministic parser directly, including qualified filters, grouping and distinct counts. Unrecognized wording may use the configured model, while rejected explicit filter/count/aggregation patterns are not passed to the model to guess. A missing space after a top/bottom ranking count is normalized. A valid model plan can still misunderstand the intended meaning of a novel question: inspect the result and generated SQL. Median and complex predicates remain unsupported.

For Windows users with Python dependencies and **qwen2.5:1.5b-instruct** already installed, stop any previous project server, then double-click **Run-With-Qwen.bat**. This starts the local project at http://127.0.0.1:8000 using the installed model; it does not download anything or expose the server externally. If it reports missing Python packages, install requirements.txt as shown above. Otherwise, use the normal launcher and configure your installed model manually. Run the four live model checks to confirm actual inference.

The structured planning path, retry, strict validation and fenced-JSON handling have automated tests using mocked model responses. Real model quality must still be verified on your own Ollama installation; a successful build and automated test suite are not proof of live accuracy.

## Model setup and evaluation (V3)
Open **AI evaluation** in the sidebar. In the local Python version, the panel discovers the models already installed in your running Ollama service. Select a chat-capable model and optionally an embedding-capable model, then click Apply model settings. No model is installed automatically. Refresh the model list if Ollama was started after the app. The configuration is held in memory until the Python server is restarted.

- **Run offline checks** executes four known-answer checks using either the real local SQLite backend or, on the static site, the deterministic browser engine. These results are not LLM results.
- **Run live model checks** actually calls the chosen local model and checks its three structured data plans and one cited document answer. A fallback or invalid result is counted as a failure. Export observed results as JSON.
- Optional hybrid retrieval combines BM25 ranks and cosine similarities from an installed embedding model. A failed embedding request or a long document falls back to BM25. The ranking threshold is heuristic, and evaluation does not prove factual correctness beyond the checked cases.
- A live model was not available in the development environment; live evaluation and embedding code were tested with mocked responses, not a real downloaded LLM.

Windows users can also double-click Setup-and-Run.bat to create a private virtual environment, install dependencies and start the local app. Stop any older version first.

## Optional real LLM mode
The local backend uses the Ollama HTTP API on 127.0.0.1:11434. Use an installed, authorized local model that supports structured JSON output. No cloud credentials are embedded.
In PowerShell, with a local model service already running:
```powershell
$env:INSIGHTFLOW_OLLAMA_MODEL = "your-installed-model-name"
python -m uvicorn server:app --port 8000
```
For macOS/Linux:
```bash
INSIGHTFLOW_OLLAMA_MODEL=your-installed-model-name python -m uvicorn server:app --port 8000
```
Reload InsightFlow and look for **Local LLM ready** (the server checks the model against the local model list). In this mode:
- The model translates questions into a small structured JSON query plan. Unknown columns or unsupported operations are rejected. No generated SQL string is executed.
- Document question answering retrieves evidence, passes only the selected passages and question to the local model, and requires valid citations or an abstention. Citations constrain the references, but do not guarantee that every claim is semantically faithful.
- If model inference is unavailable or invalid, the app clearly falls back to deterministic query parsing or retrieval-only evidence.

The LLM adapter and validation paths are exercised with mocked model responses. Real model inference has not been verified in the packaging environment. Test an actual local model before describing the project as a live LLM system.

## Developer workflow
The responsive frontend is written in React + TypeScript, with JavaScript CSV/Excel and analytics modules. Rebuild after editing:
```bash
npm install
npm run build
npm test
python -m unittest discover -s tests -p "test_*.py"
```
The Python server serves dist/ and the API. Do not use the hosted static preview to claim backend SQL execution or generated RAG answers.

## Architecture
```
React + TypeScript UI
  ├── CSV/XLSX → cleaning → analytics charts → reports
  ├── Question → offline parser / optional Ollama → validated plan
  │     └── allowlisted SELECT compiler → isolated SQLite → result
  └── TXT/Markdown/PDF → chunking → BM25 retrieval
        └── optional local Ollama → cited answer or abstention
```
- SQLite loads only the currently selected rows into an isolated in-memory database and is switched to query-only after loading. Data and identifiers are validated; rows are bound as parameters. Queries are built from a fixed operation allowlist rather than running model output.
- Local LLM integration sends question and column metadata for query planning. Document QA sends selected passages to the local model. Data is not persisted.
- PDF extraction uses pypdf, not OCR.
- No public sharing, external credentials or authentication system is included in the local version.

## Known limitations
- Descriptive analysis, not forecasting; CSV/XLSX max 10 MB, 50,000 rows, 100 columns; SQL mode max one million cells.
- XLSX reader accepts ordinary unencrypted workbooks and uses only the first sheet; formulas rely on cached values.
- Missing values preserved; exact duplicate deletion is a heuristic; manual data review is recommended.
- Natural-language SQL supports aggregate operations and group comparisons, not arbitrary joins or queries.
- BM25 is the offline retrieval path; optional local embeddings add semantic ranking but no persistent vector database. No OCR or exhaustive model faithfulness evaluation.
- This version uses FastAPI, not NestJS. A model must be configured locally for live LLM inference.
- No production security audit. Use synthetic or anonymized data in public examples.

## Real-world retail example

Upload `examples/InsightFlow_Real_Retail_Sales.csv` from the dashboard to try the app with genuine historical data instead of the default synthetic sample. The 13,515 rows are aggregated positive merchandise sales in four selected markets from the UCI Online Retail dataset (December 2010–November 2011). Each cleaned record is a monthly total for one country and product, so averages and maxima refer to those records. Revenue is in British pounds (GBP); no profit figures are available. The app identifies the bundled example by its cleaned content and applies GBP formatting to Revenue only. Other datasets retain generic numeric formatting. This is not a live feed or the company's entire sales history. The adjacent source file contains the attribution, CC BY 4.0 license and cleaning methodology.
