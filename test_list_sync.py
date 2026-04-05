import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page()

        print("Testing default list")
        await page.goto("http://localhost:5173/")
        await page.wait_for_selector("input[placeholder*='Neuer Artikel']")

        # Add item "Pfirsich" to default list
        await page.fill("input[placeholder*='Neuer Artikel']", "Pfirsich")
        await page.click("button[type='submit']")
        await page.wait_for_selector("text=Pfirsich")
        print("Pfirsich added to default list")

        # Wait for periodic sync
        await asyncio.sleep(12)

        print("Testing list '?list=123'")
        await page.goto("http://localhost:5173/?list=123")
        await page.wait_for_selector("input[placeholder*='Neuer Artikel']")

        # Check that "Pfirsich" is NOT present
        try:
            await page.wait_for_selector("text=Pfirsich", timeout=2000)
            print("ERROR: Pfirsich found in new list 123!")
            return
        except:
            print("Pfirsich not found in list 123 - OK")

        # Add item "Mango" to list 123
        await page.fill("input[placeholder*='Neuer Artikel']", "Mango")
        await page.click("button[type='submit']")
        await page.wait_for_selector("text=Mango")
        print("Mango added to list 123")

        # Wait a bit for sync
        await asyncio.sleep(12)

        print("Returning to default list")
        await page.goto("http://localhost:5173/?list=default")
        await page.wait_for_selector("input[placeholder*='Neuer Artikel']")

        # Check that Pfirsich is present
        await page.wait_for_selector("text=Pfirsich")
        print("Pfirsich found in default list - OK")

        # Check that Mango is NOT present
        try:
            await page.wait_for_selector("text=Mango", timeout=2000)
            print("ERROR: Mango found in default list!")
        except:
            print("Mango not found in default list - OK")

        await browser.close()

asyncio.run(main())