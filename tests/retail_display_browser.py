"""Optional production-build smoke test (requires Playwright and Chromium).
Run: python tests/retail_display_browser.py. Uses actual local FastAPI SQLite.
"""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]

def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    server=subprocess.Popen([sys.executable,"-m","uvicorn","server:app","--host","127.0.0.1","--port",str(port)],
                            cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1",port),timeout=.2):break
            except OSError:time.sleep(.05)
        else:raise RuntimeError("Server did not start")
        with sync_playwright() as pw:
            executable=os.getenv("CHROMIUM_PATH") or shutil.which("chromium") or shutil.which("google-chrome")
            browser=pw.chromium.launch(headless=True,args=["--no-sandbox"],**({"executable_path":executable} if executable else {}))
            page=browser.new_page(viewport={"width":1440,"height":950})
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.goto(f"http://127.0.0.1:{port}/#overview")
            expect(page.locator(".kpis")).not_to_contain_text("£")
            page.locator('input[type=file][accept=".csv,.xlsx"]').set_input_files(ROOT/"examples"/"InsightFlow_Real_Retail_Sales.csv")
            expect(page.locator(".kpis")).to_contain_text("£703,890.73")
            expect(page.locator(".kpis")).to_contain_text("Average Revenue per monthly country–product record")
            expect(page.locator(".kpis")).to_contain_text("Maximum Revenue per monthly country–product record")
            expect(page.locator(".insight-list")).to_contain_text("Average Revenue per monthly country–product record")
            page.locator("#group").select_option("Product")
            options=page.locator("#filter option")
            expect(options).to_have_count(2275) # includes All values
            last=options.last.get_attribute("value")
            page.get_by_role("textbox",name="Search filter values").fill(last[2:].lower())
            page.locator("#filter").select_option(last)
            expect(page.locator("#filter")).to_have_value(last)
            page.get_by_role("textbox",name="Search filter values").fill("not_a_real_product")
            expect(page.locator("#filter")).to_have_value(last)
            page.get_by_role("button",name="Reset filters").click()
            expect(options).to_have_count(2275)
            page.locator("#group").select_option("Date")
            months=["2010-12"]+[f"2011-{m:02d}" for m in range(1,12)]
            expect(page.locator(".group-chart .bar-label")).to_have_text(months)
            expect(page.locator(".insight-list")).to_contain_text("2011-10 leads the breakdown")
            page.locator("#metric").select_option("Units")
            expect(page.locator(".kpis")).not_to_contain_text("£")
            expect(page.locator(".charts")).not_to_contain_text("£")
            page.locator("#metric").select_option("Sales Lines")
            expect(page.locator(".kpis")).not_to_contain_text("£")
            page.locator("#metric").select_option("Revenue")
            page.get_by_role("button",name="Reports",exact=False).click()
            expect(page.locator(".report-body")).to_contain_text("Average per monthly country–product record")
            expect(page.locator(".report-body")).to_contain_text("Maximum per monthly country–product record")
            expect(page.locator(".report-body")).to_contain_text("£703,890.73")
            expect(page.locator(".report-body > ul").last.locator("li")).to_have_count(12)
            with page.expect_download() as downloaded:
                page.get_by_role("button",name="Download report").click()
            exported=Path(downloaded.value.path()).read_text(encoding="utf-8")
            assert "£703,890.73" in exported and "Average per monthly country–product record" in exported
            page.get_by_role("button",name="AI assistant",exact=False).click()
            page.get_by_role("textbox",name="Ask a question").fill("What is the average revenue?")
            page.get_by_role("button",name="Send",exact=True).click()
            expect(page.locator(".messages")).to_contain_text("Average Revenue per monthly country–product record: £52.08")
            page.get_by_role("button",name="SQL lab",exact=False).click()
            page.locator("#sqlQuestion").fill("Total revenue by month")
            page.get_by_role("button",name="Run query").click()
            expect(page.locator(".result-mode")).to_contain_text("Executed by SQLite")
            expect(page.locator("tbody tr td:first-child")).to_have_text(months)
            expect(page.locator("tbody tr td:nth-child(2)").first).to_contain_text("£")
            page.locator("#sqlQuestion").fill("How many records are there?")
            page.get_by_role("button",name="Run query").click()
            expect(page.locator("tbody")).to_contain_text("13,515")
            expect(page.locator("tbody")).not_to_contain_text("£")
            page.locator("#sqlQuestion").fill("What is the total Units?")
            page.get_by_role("button",name="Run query").click()
            expect(page.locator("tbody")).not_to_contain_text("£")
            page.get_by_role("button",name="Data workspace",exact=False).click()
            expect(page.locator("tbody tr td:nth-child(5)").first).to_contain_text("£")
            expect(page.locator("tbody tr td:nth-child(4)").first).not_to_contain_text("£")
            expect(page.locator("tbody tr td:nth-child(6)").first).not_to_contain_text("£")
            page.get_by_role("button",name="Load sample").click()
            expect(page.locator(".kpis")).not_to_contain_text("£")
            expect(page.locator(".kpis")).not_to_contain_text("monthly country–product record")
            assert not errors,errors
            print("PASS: real CSV cards, insight, all product options, search/reset, chronological chart, non-GBP measures, report export, chat, SQLite results and sample reset")
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)

if __name__=="__main__":
    main()
