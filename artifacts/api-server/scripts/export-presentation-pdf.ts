import * as fs from "fs";
import * as path from "path";
import {
  withPlaywrightSession,
  PlaywrightCircuitOpenError,
} from "../src/services/playwright-runtime";

const DEV_DOMAIN = process.env.REPLIT_DEV_DOMAIN;
const PRESENTATION_URL = `https://${DEV_DOMAIN}/protocol-presentation/`;
const OUTPUT_DIR = path.resolve(process.cwd(), "..", "..", "public", "protocols");
const TOTAL_SLIDES = 30;

const PW_AGENT_ID = "PRESENTATION_PDF";

export async function exportPresentationPDF(outputPath?: string): Promise<string> {
  if (!DEV_DOMAIN) {
    throw new Error("REPLIT_DEV_DOMAIN not set");
  }

  const finalOutputPath = outputPath || path.join(OUTPUT_DIR, "Kathryn_Smith_Protocol_Presentation.pdf");
  const outputDir = path.dirname(finalOutputPath);

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  console.log(`[Export] Launching browser via withPlaywrightSession...`);

  try {
    return await withPlaywrightSession(
      {
        agentId: PW_AGENT_ID,
        launchArgs: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
        ],
        contextOptions: {
          viewport: { width: 1920, height: 1080 },
          deviceScaleFactor: 2,
        },
      },
      async ({ context }) => {
        const page = await context.newPage();
        page.setDefaultTimeout(20000);

        console.log(`[Export] Loading presentation: ${PRESENTATION_URL}`);
        // Use domcontentloaded + an explicit wait for the first slide selector instead
        // of `networkidle` (SPAs with polling/analytics never reach networkidle).
        await page.goto(PRESENTATION_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
        await page
          .waitForSelector('[data-slide], .slide, main', { timeout: 15000 })
          .catch(() => console.warn("[Export] Slide root selector not found, continuing"));
        await page.waitForTimeout(2000);

        console.log(`[Export] Capturing ${TOTAL_SLIDES} slides...`);

        const { PDFDocument } = await import("pdf-lib");
        const pdfDoc = await PDFDocument.create();
        const slideWidth = 1920;
        const slideHeight = 1080;

        for (let i = 0; i < TOTAL_SLIDES; i++) {
          console.log(`[Export] Capturing slide ${i + 1}/${TOTAL_SLIDES}...`);
          await page.waitForTimeout(600);

          const pngBuffer = await page.screenshot({ type: "png", fullPage: false });
          const pngImage = await pdfDoc.embedPng(pngBuffer);
          const pdfPage = pdfDoc.addPage([slideWidth, slideHeight]);
          pdfPage.drawImage(pngImage, {
            x: 0,
            y: 0,
            width: slideWidth,
            height: slideHeight,
          });

          if (i < TOTAL_SLIDES - 1) {
            await page.keyboard.press("ArrowRight");
            await page.waitForTimeout(500);
          }
        }

        const pdfBytes = await pdfDoc.save();
        fs.writeFileSync(finalOutputPath, Buffer.from(pdfBytes));
        const sizeMB = (pdfBytes.length / 1024 / 1024).toFixed(2);
        console.log(`[Export] PDF saved to ${finalOutputPath} (${sizeMB} MB, ${TOTAL_SLIDES} slides)`);
        console.log("[Export] Done!");
        return finalOutputPath;
      },
    );
  } catch (err) {
    if (err instanceof PlaywrightCircuitOpenError) {
      // Preserve the existing user-facing error string so callers/log scrapers
      // looking for "circuit OPEN" continue to match.
      throw new Error(`[Export] Playwright circuit OPEN for ${PW_AGENT_ID}: ${err.state.reason ?? "cooling down"}`);
    }
    throw err;
  }
}

const isMainModule = process.argv[1]?.includes("export-presentation-pdf");
if (isMainModule) {
  exportPresentationPDF().catch((err) => {
    console.error("[Export] Fatal error:", err);
    process.exit(1);
  });
}
