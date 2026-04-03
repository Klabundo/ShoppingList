from playwright.sync_api import sync_playwright

def run_cuj(page):
    page.goto("http://localhost:5173")
    page.wait_for_timeout(2000)

    # Clean existing data if any (from previous run)
    page.goto("http://localhost:5173/settings")
    page.wait_for_timeout(1000)
    page.once("dialog", lambda dialog: dialog.accept())
    try:
        page.get_by_role("button", name="Vollständiger Reset").click(timeout=2000)
    except:
        pass
    page.wait_for_timeout(2000)

    page.goto("http://localhost:5173")
    page.wait_for_timeout(2000)

    # 1. Add normal item
    page.locator("input[type='text']").first.fill("Bananen")
    page.get_by_role("button").first.click()
    page.wait_for_timeout(1000)

    # 2. Add formatted item
    page.locator("input[type='text']").first.fill("Äpfel 2kg")
    page.get_by_role("button").first.click()
    page.wait_for_timeout(1000)

    # 3. Add test data
    try:
        page.get_by_role("button", name="Testdaten einfügen").click(timeout=2000)
        page.wait_for_timeout(1000)
    except:
        pass

    # 4. Check an item
    page.get_by_text("Bananen").first.click()
    page.wait_for_timeout(1000)

    # Go to settings
    page.goto("http://localhost:5173/settings")
    page.wait_for_timeout(2000)

    # Click first trip in history to expand
    try:
        page.get_by_text("Artikel").first.click(timeout=2000)
        page.wait_for_timeout(1500)
    except:
        pass

    page.screenshot(path="/home/jules/verification/screenshots/verification.png", full_page=True)
    page.wait_for_timeout(2000)

if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            record_video_dir="/home/jules/verification/videos",
            viewport={"width": 414, "height": 896} # Mobile viewport
        )
        page = context.new_page()
        try:
            run_cuj(page)
        finally:
            context.close()
            browser.close()
