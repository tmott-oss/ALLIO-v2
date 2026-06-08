import type { Express, Request, Response } from "express";
import { requireRole } from "../working-auth";
import { runSmokeTests, getLastSmokeReport } from "../services/smoke-tests";

export function registerSmokeTestRoutes(app: Express): void {
  app.post(
    "/api/admin/smoke-tests/run",
    requireRole("admin", "trustee"),
    async (_req: Request, res: Response) => {
      try {
        // Intentionally NO user-supplied apiBase/webBase — that would be an
        // SSRF primitive (server-side fetch with admin's session cookie).
        // Always run against the local services on this host.
        const report = await runSmokeTests({ trigger: "manual" });
        res.json(report);
      } catch (err: any) {
        res.status(500).json({ error: err?.message ?? String(err) });
      }
    },
  );

  app.get(
    "/api/admin/smoke-tests/last",
    requireRole("admin", "trustee"),
    async (_req: Request, res: Response) => {
      const report = getLastSmokeReport();
      if (!report) return res.json({ report: null });
      res.json({ report });
    },
  );
}
