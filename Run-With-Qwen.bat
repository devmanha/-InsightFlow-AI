@echo off
cd /d "%~dp0"
set "INSIGHTFLOW_OLLAMA_MODEL=qwen2.5:1.5b-instruct"
set "INSIGHTFLOW_EMBED_MODEL="
echo Starting InsightFlow with the already installed local Qwen model.
echo Open http://127.0.0.1:8000 after the server starts.
python -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
