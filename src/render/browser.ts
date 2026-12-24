import puppeteer, { type Browser, type Page } from "puppeteer";
import { config, envFlag } from "../config.ts";

export async function withBrowser<T>(use: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await puppeteer.launch({
    executablePath: config.chromePath(),
    args: [
      "--force-color-profile=srgb",
      "--hide-scrollbars",
      // Only for containers and CI machines that do not allow Chrome's own sandbox.
      ...(envFlag("CHROME_NO_SANDBOX", false) ? ["--no-sandbox"] : []),
    ],
  });
  try {
    return await use(browser);
  } finally {
    await browser.close();
  }
}

/** A page that can read local files and nothing else. Rendering must not depend on the network. */
export async function openPage(browser: Browser, width: number, height: number): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    void (/^(file|data|about|blob):/.test(request.url()) ? request.continue() : request.abort());
  });
  return page;
}
