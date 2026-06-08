import { type Express, type Request, type Response } from "express";
import { requireAuth } from "../working-auth";
import {
  PULSEDTECH_KNOWLEDGE_BASE,
  PULSEDTECH_KB_CATEGORIES,
  getKBByCategory,
  searchKnowledgeBase,
  getKBStats,
} from "../data/pulsedtech-knowledge-base";

export function registerPulsedTechKBRoutes(app: Express) {
  app.get("/api/pulsedtech/kb/categories", requireAuth, (_req: Request, res: Response) => {
    res.json(PULSEDTECH_KB_CATEGORIES);
  });

  app.get("/api/pulsedtech/kb/entries", requireAuth, (req: Request, res: Response) => {
    const { category, importance } = req.query;

    let results = [...PULSEDTECH_KNOWLEDGE_BASE];

    if (category) {
      results = results.filter(e => e.category === category);
    }
    if (importance) {
      results = results.filter(e => e.importance === importance);
    }

    res.json(results);
  });

  app.get("/api/pulsedtech/kb/search", requireAuth, (req: Request, res: Response) => {
    const { q } = req.query;
    if (!q || typeof q !== "string") {
      return res.status(400).json({ error: "Query parameter 'q' is required" });
    }
    res.json(searchKnowledgeBase(q));
  });

  app.get("/api/pulsedtech/kb/entry/:id", requireAuth, (req: Request, res: Response) => {
    const entry = PULSEDTECH_KNOWLEDGE_BASE.find(e => e.id === req.params.id);
    if (!entry) return res.status(404).json({ error: "Entry not found" });
    res.json(entry);
  });

  app.get("/api/pulsedtech/kb/stats", requireAuth, (_req: Request, res: Response) => {
    res.json(getKBStats());
  });
}
