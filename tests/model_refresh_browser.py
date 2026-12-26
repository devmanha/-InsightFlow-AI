"""Optional browser smoke test. Requires Python playwright + a Chromium executable.
Run: python tests/model_refresh_browser.py (uses mocked model status replies, not real Ollama).
"""
import asyncio
import os
import shutil
import subprocess
import sys
import socket
from pathlib import Path
from playwright.async_api import async_playwright, expect

ROOT=Path(__file__).resolve().parents[1]

async def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    server=subprocess.Popen([sys.executable,"-m","http.server",str(port),"--bind","127.0.0.1","--directory",str(ROOT/"dist")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1",port),timeout=.2):break
            except OSError:await asyncio.sleep(.05)
        else:
            raise RuntimeError("Test server did not start")
        async with async_playwright() as pw:
            chromium=os.getenv("CHROMIUM_PATH") or shutil.which("chromium") or shutil.which("google-chrome")
            opts={"executable_path":chromium} if chromium else {}
            browser=await pw.chromium.launch(headless=True,args=["--no-sandbox"],**opts)
            page=await browser.new_page(viewport={"width":1440,"height":950})
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            state={"backend_available":True,"llm_enabled":True,"llm_ready":True,"model":"qwen2.5:1.5b-instruct","embedding_model":None,"embedding_ready":False,"ollama_reachable":True,"installed_models":["qwen2.5:1.5b-instruct"]}
            delay=.15
            fail=False
            request_count=0
            async def route_status(route):
                nonlocal request_count
                request_count+=1
                await asyncio.sleep(delay)
                if fail:
                    await route.fulfill(status=503,json={"detail":"Unavailable"})
                else:
                    await route.fulfill(json=state)
            await page.route("**/api/status",route_status)
            await page.goto(f"http://127.0.0.1:{port}/#lab")
            refresh=page.get_by_role("button",name="Refresh model list")
            await expect(refresh).to_be_enabled()
            count=request_count
            delay=.65
            await refresh.click()
            await expect(page.get_by_role("button",name="Refreshing…")).to_be_disabled()
            await expect(page.get_by_text("Checking Python and Ollama for installed models…")).to_be_visible()
            await expect(page.get_by_text("Model list refreshed. 1 model found.",exact=True)).to_be_visible()
            assert request_count==count+1
            print("PASS: loading, one real fetch, and unchanged model confirmation")
            state["installed_models"]=["qwen2.5:1.5b-instruct","test-model"]
            await refresh.click()
            await expect(page.get_by_text("Model list refreshed. 2 models found.",exact=True)).to_be_visible()
            await page.locator("#chatModel").select_option("test-model")
            await refresh.click()
            await expect(refresh).to_be_enabled()
            await expect(page.locator("#chatModel")).to_have_value("test-model")
            print("PASS: changed catalog and unsaved selection retained")
            state["ollama_reachable"]=False
            state["llm_ready"]=False
            state["installed_models"]=[]
            await refresh.click()
            await expect(page.get_by_role("alert")).to_contain_text("Ollama is unavailable")
            print("PASS: Ollama unavailable message")
            fail=True
            await refresh.click()
            await expect(page.get_by_role("alert")).to_contain_text("Cannot reach the Python backend")
            retry=page.get_by_role("button",name="Retry connection")
            await expect(retry).to_be_visible()
            fail=False
            state["ollama_reachable"]=True
            state["llm_ready"]=True
            state["installed_models"]=["qwen2.5:1.5b-instruct"]
            await retry.click()
            await expect(page.get_by_text("Model list refreshed. 1 model found.",exact=True)).to_be_visible()
            await expect(page.get_by_role("button",name="Run live model checks")).to_be_enabled()
            await expect(page.locator("#chatModel")).to_have_value("qwen2.5:1.5b-instruct")
            assert not errors,errors
            print("PASS: backend failure and retry recovery")
            await browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)

if __name__=="__main__":
    asyncio.run(main())
