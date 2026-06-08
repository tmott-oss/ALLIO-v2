import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, PlayCircle, RefreshCw, FileCog, CheckCircle2, AlertTriangle } from "lucide-react";

interface WorkerHealth {
  isRunning: boolean;
  isPaused: boolean;
  totalTicks: number;
  lastError: string | null;
  awaitingHumanReview: number;
  lastSummary: null | {
    startedAt: string;
    completedAt: string | null;
    applied: number;
    appliedSkippedIdempotent: number;
    deferred: number;
    deferredSkippedExisting: number;
    errors: number;
    paused: boolean;
  };
}

function timeAgo(d?: string | null): string {
  if (!d) return "never";
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function ImplementationWorkerCard() {
  const [health, setHealth] = useState<WorkerHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/sentinel/implementation-worker/health", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHealth(await res.json());
    } catch (err) {
      console.error("[ImplementationWorkerCard] load failed:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const trigger = async () => {
    setTriggering(true);
    try {
      await fetch("/api/sentinel/implementation-worker/run", { method: "POST", credentials: "include" });
      setTimeout(load, 1500);
    } finally {
      setTriggering(false);
    }
  };

  const summary = health?.lastSummary;
  const awaiting = health?.awaitingHumanReview ?? 0;

  return (
    <Card className="bg-slate-900/50 border-slate-700/50" data-testid="card-implementation-worker">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <FileCog className="h-4 w-4 text-emerald-400" />
              Implementation Worker
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              Drains the approved implementation queue every 5 minutes. Safe
              changes auto-apply; risky changes get a manifest for human review.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={load}
              disabled={loading}
              data-testid="button-impl-worker-refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={trigger}
              disabled={triggering || health?.isRunning}
              data-testid="button-impl-worker-run"
            >
              {triggering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlayCircle className="h-3.5 w-3.5 mr-1" />
              )}
              Run now
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          {health?.isPaused && (
            <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40" data-testid="badge-impl-worker-paused">
              paused (flag file)
            </Badge>
          )}
          {health?.isRunning && (
            <Badge className="bg-sky-500/20 text-sky-300 border-sky-500/40">
              <Loader2 className="h-3 w-3 mr-1 animate-spin" /> running
            </Badge>
          )}
          {!health?.isPaused && !health?.isRunning && (
            <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40" data-testid="badge-impl-worker-idle">
              <CheckCircle2 className="h-3 w-3 mr-1" /> idle
            </Badge>
          )}
          <Badge variant="outline" className="text-xs text-slate-300 border-slate-600">
            ticks: {health?.totalTicks ?? 0}
          </Badge>
          {awaiting > 0 && (
            <Badge
              className="bg-orange-500/20 text-orange-300 border-orange-500/40"
              data-testid="badge-impl-worker-awaiting"
            >
              <AlertTriangle className="h-3 w-3 mr-1" />
              {awaiting} awaiting human review
            </Badge>
          )}
        </div>

        {health?.lastError && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded p-2">
            Last error: {health.lastError}
          </div>
        )}

        {summary ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <Stat label="Applied" value={summary.applied} accent="text-emerald-300" />
            <Stat label="Idempotent" value={summary.appliedSkippedIdempotent} accent="text-slate-300" />
            <Stat label="Deferred" value={summary.deferred} accent="text-amber-300" />
            <Stat label="Errors" value={summary.errors} accent={summary.errors > 0 ? "text-rose-300" : "text-slate-300"} />
          </div>
        ) : (
          <div className="text-xs text-slate-400">No tick has run yet.</div>
        )}

        <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-800">
          Last tick: {timeAgo(summary?.completedAt || summary?.startedAt || null)}
          {" · "}
          Manifests under <code className="text-slate-400">.local/implementation-todo/</code>
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent: string }) {
  return (
    <div className="bg-slate-800/40 rounded p-2 border border-slate-700/40">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-lg font-semibold ${accent}`}>{value}</div>
    </div>
  );
}
