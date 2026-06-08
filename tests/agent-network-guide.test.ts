import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
// pdf-parse's index.js runs a debug harness on import; the lib entry is side-effect free.
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import {
  loadRoster,
  deriveRoster,
  buildAgentNetworkPdf,
  PDF_PATH,
} from "../scripts/operational/generate-agent-network-pdf.mjs";

// Collect per-page text so we can assert on individual pages (e.g. no blanks)
// instead of only the concatenated document text pdf-parse returns by default.
function renderPagesText(buffer: Buffer) {
  const pages: string[] = [];
  function pagerender(pageData: any) {
    return pageData
      .getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
      .then((textContent: any) => {
        let lastY: number | undefined;
        let text = "";
        for (const item of textContent.items) {
          if (lastY === item.transform[5] || lastY === undefined) {
            text += item.str;
          } else {
            text += "\n" + item.str;
          }
          lastY = item.transform[5];
        }
        pages.push(text);
        return text;
      });
  }
  return pdfParse(buffer, { pagerender }).then((data: any) => ({ data, pages }));
}

const roster = loadRoster();
const derived = deriveRoster(roster);
const agentNames = roster.divisions.flatMap((d: any) => d.agents.map((a: any[]) => a[0]));

describe("ALLIO Agent Network Guide PDF", () => {
  let committedBuffer: Buffer;
  let committedText: string;
  let committedPages: string[];
  let committedNumPages: number;

  beforeAll(async () => {
    committedBuffer = fs.readFileSync(PDF_PATH);
    const { data, pages } = await renderPagesText(committedBuffer);
    committedText = data.text;
    committedNumPages = data.numpages;
    committedPages = pages;
  });

  it("has at least one agent and division in the roster", () => {
    expect(agentNames.length).toBeGreaterThan(0);
    expect(derived.totalDivisions).toBeGreaterThan(0);
    expect(derived.totalAgents).toBe(agentNames.length);
  });

  it("mentions every agent from agent-roster.json", () => {
    const missing = agentNames.filter((name: string) => !committedText.includes(name));
    expect(missing).toEqual([]);
  });

  it("has a stable page count with no blank pages", () => {
    expect(committedPages.length).toBe(committedNumPages);
    committedPages.forEach((pageText, i) => {
      expect(pageText.replace(/\s+/g, ""), `page ${i + 1} should not be blank`).not.toBe("");
    });
  });

  it("has correct sequential 'Page X of N' footers on every page", () => {
    const total = committedNumPages;
    const footers = committedText.match(/Page (\d+) of (\d+)/g) ?? [];
    expect(footers.length).toBe(total);
    for (let i = 0; i < total; i++) {
      expect(footers).toContain(`Page ${i + 1} of ${total}`);
    }
    // Every footer must reference the same, correct total.
    for (const f of footers) {
      const n = Number(f.match(/of (\d+)/)![1]);
      expect(n).toBe(total);
    }
  });

  it("cover totals match the JSON-derived agent and division counts", () => {
    const normalized = committedText.replace(/\s+/g, " ");
    const m = normalized.match(/(\d+)\s+Agents?\s*\|\s*(\d+)\s+Divisions?/);
    expect(m, "cover 'N Agents | N Divisions' line should exist").not.toBeNull();
    expect(Number(m![1])).toBe(derived.totalAgents);
    expect(Number(m![2])).toBe(derived.totalDivisions);
  });

  it("committed PDF is up to date with agent-roster.json", async () => {
    const { buffer, totalPages, totalAgents, totalDivisions } = await buildAgentNetworkPdf(roster);
    const { data: freshData, pages: freshPages } = await renderPagesText(buffer);

    // Page count must match between the freshly generated and committed PDF.
    expect(freshData.numpages).toBe(committedNumPages);
    expect(totalPages).toBe(committedNumPages);

    // Agent coverage must be identical.
    const freshMissing = agentNames.filter((name: string) => !freshData.text.includes(name));
    expect(freshMissing).toEqual([]);

    // Derived totals must match the committed cover.
    expect(totalAgents).toBe(derived.totalAgents);
    expect(totalDivisions).toBe(derived.totalDivisions);

    // No blank pages in the regenerated guide either.
    expect(freshPages.length).toBe(freshData.numpages);
    freshPages.forEach((pageText, i) => {
      expect(pageText.replace(/\s+/g, ""), `regenerated page ${i + 1} should not be blank`).not.toBe("");
    });
  });
});
