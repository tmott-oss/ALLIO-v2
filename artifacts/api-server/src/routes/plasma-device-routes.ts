import { type Express, type Request, type Response } from "express";
import { db } from "../db";
import { plasmaDevices, plasmaSessionLogs, plasmaProtocolMappings } from "@shared/schema";
import { eq, desc, and, sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../middleware/auth";
import { generateP3V4Mapping, getAllP3V4Mappings, P3V4_DEVICE_SPECS } from "../data/p3v4-protocol-mappings";
import { generateToneWav } from "../services/frequency-generator";
import { RIFE_FREQUENCY_PROTOCOLS } from "../data/rife-frequency-protocols";

export function registerPlasmaDeviceRoutes(app: Express) {

  app.get("/api/plasma/device-specs", requireAuth, async (_req: Request, res: Response) => {
    res.json(P3V4_DEVICE_SPECS);
  });

  app.get("/api/plasma/devices", requireAuth, async (req: Request, res: Response) => {
    try {
      const devices = await db.select().from(plasmaDevices)
        .where(eq(plasmaDevices.isActive, true))
        .orderBy(desc(plasmaDevices.createdAt));
      res.json(devices);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/devices/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const [device] = await db.select().from(plasmaDevices)
        .where(eq(plasmaDevices.id, req.params.id));
      if (!device) return res.status(404).json({ error: "Device not found" });
      res.json(device);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/plasma/devices", requireAuth, requireRole("admin", "doctor"), async (req: Request, res: Response) => {
    try {
      const [device] = await db.insert(plasmaDevices).values({
        name: req.body.name || "PulsedTech P3V4",
        manufacturer: req.body.manufacturer || "PulsedTech Research",
        model: req.body.model || "P3V4",
        serialNumber: req.body.serialNumber,
        connectionType: req.body.connectionType || "audio_output",
        clinicId: req.body.clinicId,
        assignedDoctorId: req.body.assignedDoctorId,
        notes: req.body.notes,
      }).returning();
      res.json(device);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/plasma/devices/:id", requireAuth, requireRole("admin", "doctor"), async (req: Request, res: Response) => {
    try {
      const [device] = await db.update(plasmaDevices)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(plasmaDevices.id, req.params.id))
        .returning();
      if (!device) return res.status(404).json({ error: "Device not found" });
      res.json(device);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/plasma/devices/:id/status", requireAuth, async (req: Request, res: Response) => {
    try {
      const [device] = await db.update(plasmaDevices)
        .set({ status: req.body.status, updatedAt: new Date() })
        .where(eq(plasmaDevices.id, req.params.id))
        .returning();
      if (!device) return res.status(404).json({ error: "Device not found" });
      res.json(device);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/protocol-mappings", requireAuth, async (req: Request, res: Response) => {
    try {
      const { protocolId } = req.query;
      if (protocolId) {
        const all = await getAllP3V4Mappings();
        const mapping = all.find(m => m.rifeProtocolId === String(protocolId));
        if (!mapping) {
          const legacy = generateP3V4Mapping(protocolId as string);
          if (legacy) return res.json(legacy);
          return res.status(404).json({ error: "Protocol not found" });
        }
        return res.json(mapping);
      }
      res.json(await getAllP3V4Mappings());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/protocol-mappings/:rifeProtocolId/tones", requireAuth, async (req: Request, res: Response) => {
    try {
      const all = await getAllP3V4Mappings();
      const mapping =
        all.find(m => m.rifeProtocolId === req.params.rifeProtocolId) ??
        generateP3V4Mapping(req.params.rifeProtocolId);
      if (!mapping) return res.status(404).json({ error: "Protocol not found" });

      const tones = mapping.frequencySequence.map(step => {
        const audioWaveform: "sine" | "square" | "triangle" | "sawtooth" =
          step.waveform === "damped_sine" || step.waveform === "pulsed_sine"
            ? "sine"
            : step.waveform;
        const tone = generateToneWav({
          frequencyHz: step.frequencyHz,
          durationSeconds: step.durationSeconds,
          waveformType: audioWaveform,
          amplitude: step.intensity / 100,
        });
        return {
          frequencyHz: step.frequencyHz,
          durationSeconds: step.durationSeconds,
          waveform: step.waveform,
          intensity: step.intensity,
          audioBase64: tone.audioBase64,
          format: tone.format,
        };
      });

      res.json({
        protocolId: mapping.rifeProtocolId,
        conditionName: mapping.conditionName,
        totalDurationMinutes: mapping.totalDurationMinutes,
        tones,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/plasma/sessions", requireAuth, requireRole("admin", "doctor"), async (req: Request, res: Response) => {
    try {
      const protocol = RIFE_FREQUENCY_PROTOCOLS.find(p => p.id === req.body.protocolId);
      const [session] = await db.insert(plasmaSessionLogs).values({
        deviceId: req.body.deviceId,
        memberId: req.body.memberId,
        doctorId: req.body.doctorId,
        protocolId: req.body.protocolId,
        protocolName: req.body.protocolName || protocol?.conditionName || "Custom Session",
        frequencies: req.body.frequencies || protocol?.primaryFrequencies || [],
        waveformType: req.body.waveformType || "square",
        plannedDurationMinutes: req.body.plannedDurationMinutes,
        intensityLevel: req.body.intensityLevel || 50,
        sweepMode: req.body.sweepMode || false,
        sweepRangeHz: req.body.sweepRangeHz,
        practitionerNotes: req.body.practitionerNotes,
        vitalsBefore: req.body.vitalsBefore,
        sessionStatus: "scheduled",
      }).returning();

      res.json(session);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/plasma/sessions/:id/start", requireAuth, async (req: Request, res: Response) => {
    try {
      const [session] = await db.update(plasmaSessionLogs)
        .set({
          sessionStatus: "in_progress",
          startedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(plasmaSessionLogs.id, req.params.id))
        .returning();

      if (session?.deviceId) {
        await db.update(plasmaDevices)
          .set({ status: "in_session", updatedAt: new Date() })
          .where(eq(plasmaDevices.id, session.deviceId));
      }

      res.json(session);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch("/api/plasma/sessions/:id/complete", requireAuth, async (req: Request, res: Response) => {
    try {
      const now = new Date();
      const [existing] = await db.select().from(plasmaSessionLogs)
        .where(eq(plasmaSessionLogs.id, req.params.id));
      if (!existing) return res.status(404).json({ error: "Session not found" });

      const durationMinutes = existing.startedAt
        ? Math.round((now.getTime() - new Date(existing.startedAt).getTime()) / 60000)
        : req.body.durationMinutes || 0;

      const [session] = await db.update(plasmaSessionLogs)
        .set({
          sessionStatus: "completed",
          completedAt: now,
          durationMinutes,
          vitalsAfter: req.body.vitalsAfter,
          memberFeedback: req.body.memberFeedback,
          sideEffects: req.body.sideEffects,
          outcomeRating: req.body.outcomeRating,
          practitionerNotes: req.body.practitionerNotes || existing.practitionerNotes,
          updatedAt: now,
        })
        .where(eq(plasmaSessionLogs.id, req.params.id))
        .returning();

      if (existing.deviceId) {
        await db.update(plasmaDevices)
          .set({
            status: "standby",
            totalSessionCount: sql`total_session_count + 1`,
            totalSessionMinutes: sql`total_session_minutes + ${durationMinutes}`,
            updatedAt: now,
          })
          .where(eq(plasmaDevices.id, existing.deviceId));
      }

      res.json(session);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/sessions", requireAuth, async (req: Request, res: Response) => {
    try {
      const { deviceId, memberId, status, limit } = req.query;
      let query = db.select().from(plasmaSessionLogs).orderBy(desc(plasmaSessionLogs.createdAt));

      const conditions = [];
      if (deviceId) conditions.push(eq(plasmaSessionLogs.deviceId, deviceId as string));
      if (memberId) conditions.push(eq(plasmaSessionLogs.memberId, memberId as string));
      if (status) conditions.push(eq(plasmaSessionLogs.sessionStatus, status as any));

      if (conditions.length > 0) {
        query = query.where(and(...conditions)) as any;
      }

      const sessions = await query.limit(Number(limit) || 50);
      res.json(sessions);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/sessions/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const [session] = await db.select().from(plasmaSessionLogs)
        .where(eq(plasmaSessionLogs.id, req.params.id));
      if (!session) return res.status(404).json({ error: "Session not found" });
      res.json(session);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // DELETE is intentionally admin/doctor only and rolls back the device
  // counters if it removes a completed session, so the smoke harness can run
  // a true create→start→complete→delete lifecycle without leaving phantom
  // device-total drift behind. Returns 404 on missing rows so the harness
  // can distinguish "no such session" from "auth failed".
  app.delete("/api/plasma/sessions/:id", requireAuth, requireRole("admin", "doctor"), async (req: Request, res: Response) => {
    try {
      // Wrap the existence check, the row delete, and the device-counter
      // rollback in a single transaction so a mid-operation failure can't
      // leave the session deleted while the parent device's totals still
      // include its minutes/count.
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(plasmaSessionLogs)
          .where(eq(plasmaSessionLogs.id, req.params.id));
        if (!existing) return { notFound: true as const };

        await tx.delete(plasmaSessionLogs).where(eq(plasmaSessionLogs.id, req.params.id));

        if (existing.sessionStatus === "completed" && existing.deviceId) {
          const minutes = existing.durationMinutes ?? 0;
          await tx.update(plasmaDevices)
            .set({
              totalSessionCount: sql`GREATEST(total_session_count - 1, 0)`,
              totalSessionMinutes: sql`GREATEST(total_session_minutes - ${minutes}, 0)`,
              updatedAt: new Date(),
            })
            .where(eq(plasmaDevices.id, existing.deviceId));
        }
        return { notFound: false as const };
      });

      if (result.notFound) return res.status(404).json({ error: "Session not found" });
      res.json({ success: true, id: req.params.id });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/plasma/sessions/stats/summary", requireAuth, async (req: Request, res: Response) => {
    try {
      const { deviceId } = req.query;
      const conditions = [eq(plasmaSessionLogs.sessionStatus, "completed")];
      if (deviceId) conditions.push(eq(plasmaSessionLogs.deviceId, deviceId as string));

      const stats = await db.select({
        totalSessions: sql<number>`count(*)`,
        totalMinutes: sql<number>`coalesce(sum(duration_minutes), 0)`,
        avgDuration: sql<number>`coalesce(avg(duration_minutes), 0)`,
        avgRating: sql<number>`coalesce(avg(outcome_rating), 0)`,
        uniqueMembers: sql<number>`count(distinct member_id)`,
        uniqueProtocols: sql<number>`count(distinct protocol_id)`,
      }).from(plasmaSessionLogs).where(and(...conditions));

      const recentSessions = await db.select().from(plasmaSessionLogs)
        .where(and(...conditions))
        .orderBy(desc(plasmaSessionLogs.completedAt))
        .limit(5);

      const protocolBreakdown = await db.select({
        protocolName: plasmaSessionLogs.protocolName,
        count: sql<number>`count(*)`,
        avgRating: sql<number>`coalesce(avg(outcome_rating), 0)`,
      }).from(plasmaSessionLogs)
        .where(and(...conditions))
        .groupBy(plasmaSessionLogs.protocolName)
        .orderBy(sql`count(*) DESC`)
        .limit(10);

      res.json({
        summary: stats[0],
        recentSessions,
        protocolBreakdown,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
}
