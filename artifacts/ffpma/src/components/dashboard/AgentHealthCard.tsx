import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Activity } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";

interface SelfTestResult {
  status: "live" | "offline" | "unconfigured" | "static_offline";
  reason: string;
  latencyMs?: number;
  at?: string;
}

interface AgentRow {
  agentId: string;
  provider: string;
  model: string;
  division: string;
  status: string;
  reason?: string;
  credentialStatus: string;
  operationalState: string;
  lastSelfTestAt: string | null;
  lastSelfTestResult: SelfTestResult | null;
  lastSuccessfulTask?: { at: string | null; title: string | null } | null;
  pendingTasks?: number;
  completedTasks?: number;
}

interface HealthResponse {
  summary: { live: number; total: number; offline: number; staticOffline: number };
  agents: AgentRow[];
  checkedAt: string;
}

const STATE_COLOR: Record<string, string> = {
  operational: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
  model_down: "bg-red-500/20 text-red-200 border-red-400/40",
  provider_down: "bg-orange-500/20 text-orange-200 border-orange-400/40",
  unconfigured: "bg-slate-500/20 text-slate-200 border-slate-400/40",
  static_offline: "bg-amber-500/20 text-amber-200 border-amber-400/40",
};

function timeAgo(iso?: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return "just now";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m ago";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function AgentHealthCard() {
  const [selected, setSelected] = useState<AgentRow | null>(null);

  const [forcing, setForcing] = useState(false);

  const { data, isLoading, isFetching, refetch } = useQuery<HealthResponse>({
    queryKey: ["/api/sentinel/agents/health"],
    queryFn: () => apiRequest("GET", "/api/sentinel/agents/health").then((r) => r.json()),
    refetchInterval: 60_000,
  });

  const refreshForced = async () => {
    try {
      setForcing(true);
      await apiRequest("GET", "/api/sentinel/agents/health?force=1");
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/agents/health"] });
      await refetch();
    } finally {
      setForcing(false);
    }
  };

  const agents = data?.agents ?? [];
  const sorted = [...agents].sort((a, b) => {
    const order = ["model_down", "provider_down", "unconfigured", "static_offline", "operational"];
    return order.indexOf(a.operationalState) - order.indexOf(b.operationalState) || a.agentId.localeCompare(b.agentId);
  });

  return (
    <Card className="bg-slate-900/40 border-cyan-500/20" data-testid="card-agent-health">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-white">
              <Activity className="h-5 w-5 text-cyan-300" />
              Agent Network Health
              {data?.summary && (
                <Badge variant="outline" className="ml-2 border-cyan-400/40 text-cyan-100">
                  {data.summary.live}/{data.summary.total} live
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="text-white/60">
              Boot self-test results per agent (provider + model). Click an offline agent to see the probe reason. Auto-refreshes every 60s.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshForced}
              disabled={forcing || isFetching}
              data-testid="button-refresh-agent-health"
            >
              {forcing || isFetching ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              <span className="ml-2">Refresh</span>
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center gap-2 text-white/70 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading agent health…
          </div>
        ) : sorted.length === 0 ? (
          <div className="text-sm text-white/60">No agents reported.</div>
        ) : (
          <div className="overflow-auto max-h-[28rem] rounded-lg border border-white/10">
            <table className="w-full text-sm text-left" data-testid="table-agent-health">
              <thead className="bg-slate-950/60 text-white/60 sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2 w-8"></th>
                  <th className="px-3 py-2">Agent</th>
                  <th className="px-3 py-2">Division</th>
                  <th className="px-3 py-2">Provider / Model</th>
                  <th className="px-3 py-2">State</th>
                  <th className="px-3 py-2">Last Self-Test</th>
                  <th className="px-3 py-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((a) => {
                  const cls = STATE_COLOR[a.operationalState] || STATE_COLOR.unconfigured;
                  const isLive = a.status === "live";
                  const dotClass = isLive
                    ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                    : "bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]";
                  const clickable = !isLive;
                  return (
                    <tr
                      key={a.agentId}
                      onClick={clickable ? () => setSelected(a) : undefined}
                      className={`border-t border-white/5 ${clickable ? "cursor-pointer hover:bg-red-500/10" : "hover:bg-white/5"}`}
                      data-testid={`row-agent-health-${a.agentId}`}
                    >
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-full ${dotClass}`}
                          aria-label={isLive ? "live" : "offline"}
                          data-testid={`dot-agent-${a.agentId}`}
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-white">{a.agentId}</td>
                      <td className="px-3 py-2 text-white/70">{a.division}</td>
                      <td className="px-3 py-2 text-white/70">
                        <div className="text-xs">{a.provider}</div>
                        <div className="text-xs text-white/50 font-mono truncate max-w-[14rem]">{a.model}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className={cls}>
                          {a.operationalState}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-white/60 text-xs">{timeAgo(a.lastSelfTestAt)}</td>
                      <td className="px-3 py-2 text-white/60 text-xs max-w-[28rem] truncate" title={a.reason || a.lastSelfTestResult?.reason || ""}>
                        {a.reason || a.lastSelfTestResult?.reason || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="bg-slate-900 border-white/10 text-white" data-testid="dialog-agent-health-reason">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" />
              <span className="font-mono">{selected?.agentId}</span>
              <Badge variant="outline" className={selected ? STATE_COLOR[selected.operationalState] || STATE_COLOR.unconfigured : ""}>
                {selected?.operationalState}
              </Badge>
            </DialogTitle>
            <DialogDescription className="text-white/60">
              {selected?.provider} · <span className="font-mono">{selected?.model}</span>
              {selected?.division ? <> · division: {selected.division}</> : null}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <div className="text-xs uppercase tracking-wide text-white/40 mb-1">Probe reason</div>
              <pre
                className="whitespace-pre-wrap break-words rounded-md bg-black/40 border border-white/10 p-3 text-white/80"
                data-testid="text-agent-health-reason"
              >
                {selected?.reason || selected?.lastSelfTestResult?.reason || "No reason reported."}
              </pre>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs text-white/60">
              <div>
                <div className="text-white/40 uppercase tracking-wide">Last self-test</div>
                <div>{timeAgo(selected?.lastSelfTestAt)}</div>
              </div>
              <div>
                <div className="text-white/40 uppercase tracking-wide">Latency</div>
                <div>{selected?.lastSelfTestResult?.latencyMs != null ? `${selected.lastSelfTestResult.latencyMs}ms` : "—"}</div>
              </div>
              <div>
                <div className="text-white/40 uppercase tracking-wide">Credential</div>
                <div>{selected?.credentialStatus}</div>
              </div>
              <div>
                <div className="text-white/40 uppercase tracking-wide">Pending tasks</div>
                <div>{selected?.pendingTasks ?? 0}</div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
