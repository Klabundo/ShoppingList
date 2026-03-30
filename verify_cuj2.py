from playwright.sync_api import sync_playwright
import os

def run_cuj(page):
    page.goto("http://localhost:5173/")
    page.wait_for_timeout(1000)

    # Click on the settings icon
    page.click("button:has(svg.lucide-settings)")
    page.wait_for_timeout(1000)

    # Put a bad URL into Ollama URL to trigger an error
    page.fill('input[placeholder="z.B. http://192.168.1.100:11434"]', "http://invalid-url-that-fails.com")
    page.wait_for_timeout(1000)

    # Trigger blur/fetchModels
    page.click("h2:has-text('Ollama KI-Modell')")
    page.wait_for_timeout(2000)

    # Ensure the red text is visible
    page.wait_for_selector("p.text-red-500", state="visible")

    # Scroll to the bottom to see the error message clearly
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_timeout(1000)

    # Take screenshot
    os.makedirs("/tmp/verification/screenshots", exist_ok=True)
    page.screenshot(path="/tmp/verification/screenshots/verification2.png")
    page.wait_for_timeout(1000)

if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        os.makedirs("/tmp/verification/videos", exist_ok=True)
        context = browser.new_context(record_video_dir="/tmp/verification/videos")
        page = context.new_page()
        try:
            run_cuj(page)
        except Exception as e:
            print(f"Error: {e}")
            page.screenshot(path="/tmp/verification/screenshots/error.png")
            raise
        finally:
            context.close()
            browser.close()
