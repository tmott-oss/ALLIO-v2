import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { RoleToggle } from "@/components/role-toggle";
import { 
  Users, 
  ShoppingCart, 
  BookOpen, 
  TrendingUp,
  Activity,
  Calendar,
  RefreshCw,
  UserPlus,
  GraduationCap,
  Package,
  Building2,
  FileText,
  BarChart3,
  Download,
  AlertCircle,
  CheckCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Palette,
  Check,
  X,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
  AlertTriangle,
  Clock,
  ArrowLeftRight,
  CreditCard,
  DollarSign,
  Stethoscope,
  Server,
  Database,
  Zap,
  BellOff,
  Bell,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { User, MemberProfile, Order, TrainingModule, Quiz, UiRefactorProposal, Payment } from "@shared/schema";

interface DatabasePoolDetails {
  total: number;
  idle: number;
  waiting: number;
}

interface DeepHealthDependency {
  name: string;
  status: "pass" | "fail" | "degraded" | "unconfigured";
  latencyMs?: number;
  error?: string;
  details?: DatabasePoolDetails;
}

interface CircuitBreakerStat {
  state: "CLOSED" | "OPEN" | "HALF_OPEN";
  failures: number;
  successes: number;
  lastFailure?: string;
  lastSuccess?: string;
  openedAt?: string;
  totalCalls: number;
  totalFailures: number;
  totalSuccesses: number;
}

interface DeepHealthData {
  status: "healthy" | "degraded" | "critical";
  timestamp: string;
  uptime: { seconds: number; formatted: string };
  dependencies: DeepHealthDependency[];
  circuitBreakers: Record<string, CircuitBreakerStat>;
  metrics: {
    errorRatePercent: number;
    avgResponseTimeMs: number;
    recentRequestCount: number;
  };
  memory: {
    rss: string;
    heapUsed: string;
    heapTotal: string;
  };
  database: {
    pool: DatabasePoolDetails;
    latencyMs?: number;
  };
  node: {
    version: string;
    pid: number;
    platform: string;
  };
}

function SystemHealthDashboard() {
  const { data: health, isLoading, refetch, isFetching } = useQuery<DeepHealthData>({
    queryKey: ["/api/health/deep"],
    queryFn: () => fetch("/api/health/deep").then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }),
    refetchInterval: 30000,
    retry: 1,
  });

  const statusBg = {
    healthy: "bg-green-500/20 border-green-500/30",
    degraded: "bg-amber-500/20 border-amber-500/30",
    critical: "bg-red-500/20 border-red-500/30",
  };

  const depStatusBg: Record<string, string> = {
    pass: "bg-green-500/10 border-green-500/20",
    degraded: "bg-amber-500/10 border-amber-500/20",
    fail: "bg-red-500/10 border-red-500/20",
    unconfigured: "bg-gray-500/10 border-gray-500/20",
  };

  const depLabels: Record<string, string> = {
    database: "PostgreSQL Database",
    stripe: "Stripe Payments",
    woocommerce: "WooCommerce",
    signnow: "SignNow",
    google_drive: "Google Drive",
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-500" />
            System Health Monitor
          </h2>
          <p className="text-sm text-muted-foreground mt-1">Real-time status of all platform dependencies and services</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          {isFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
        </div>
      ) : !health ? (
        <Card className="border-red-500/20">
          <CardContent className="py-8 text-center">
            <AlertCircle className="w-10 h-10 mx-auto mb-3 text-red-400" />
            <p className="text-muted-foreground">Could not load health data. You may not have admin access to this endpoint.</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className={`rounded-xl border p-6 ${statusBg[health.status]}`}>
            <div className="flex items-center gap-4">
              <div className={`w-14 h-14 rounded-full border-2 flex items-center justify-center ${health.status === "healthy" ? "border-green-400 bg-green-500/20" : health.status === "degraded" ? "border-amber-400 bg-amber-500/20" : "border-red-400 bg-red-500/20"}`}>
                {health.status === "healthy" ? (
                  <CheckCircle2 className="w-7 h-7 text-green-400" />
                ) : health.status === "degraded" ? (
                  <AlertTriangle className="w-7 h-7 text-amber-400" />
                ) : (
                  <AlertCircle className="w-7 h-7 text-red-400" />
                )}
              </div>
              <div>
                <p className={`text-2xl font-bold capitalize ${health.status === "healthy" ? "text-green-600" : health.status === "degraded" ? "text-amber-600" : "text-red-600"}`}>{health.status}</p>
                <p className="text-sm text-muted-foreground">Last checked: {new Date(health.timestamp).toLocaleTimeString()}</p>
              </div>
              <div className="ml-auto grid grid-cols-3 gap-6 text-right">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">Uptime</p>
                  <p className="text-lg font-semibold">{health.uptime.formatted}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">Error Rate</p>
                  <p className={`text-lg font-semibold ${health.metrics.errorRatePercent > 5 ? "text-red-600" : health.metrics.errorRatePercent > 1 ? "text-amber-600" : "text-green-600"}`}>
                    {health.metrics.errorRatePercent}%
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">Avg Response</p>
                  <p className={`text-lg font-semibold ${health.metrics.avgResponseTimeMs > 3000 ? "text-red-600" : health.metrics.avgResponseTimeMs > 1000 ? "text-amber-600" : "text-green-600"}`}>
                    {health.metrics.avgResponseTimeMs}ms
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {health.dependencies.map((dep) => (
              <Card key={dep.name} className={`border ${depStatusBg[dep.status]}`}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="font-medium text-sm">{depLabels[dep.name] || dep.name}</p>
                      {dep.latencyMs !== undefined && (
                        <p className="text-xs text-muted-foreground">{dep.latencyMs}ms latency</p>
                      )}
                    </div>
                    <Badge className={`text-xs capitalize ${dep.status === "pass" ? "bg-green-500/20 text-green-700" : dep.status === "degraded" ? "bg-amber-500/20 text-amber-700" : dep.status === "fail" ? "bg-red-500/20 text-red-700" : "bg-gray-500/20 text-gray-700"}`}>
                      {dep.status}
                    </Badge>
                  </div>
                  {dep.error && (
                    <p className="text-xs text-red-600 mt-1 line-clamp-2">{dep.error}</p>
                  )}
                  {dep.details && dep.name === "database" && (
                    <div className="flex gap-3 mt-2 text-xs text-muted-foreground">
                      <span>Pool: {dep.details?.total ?? 0}</span>
                      <span>Idle: {dep.details?.idle ?? 0}</span>
                      <span>Waiting: {dep.details?.waiting ?? 0}</span>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-500" />
                  Circuit Breakers
                </CardTitle>
                <CardDescription>External API call protection status</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {Object.entries(health.circuitBreakers).map(([name, cb]) => (
                    <div key={name} className="flex items-center justify-between py-2 border-b last:border-0">
                      <div>
                        <p className="text-sm font-medium capitalize">{name}</p>
                        <p className="text-xs text-muted-foreground">
                          {cb.totalCalls} calls · {cb.totalFailures} failures
                        </p>
                      </div>
                      <div className="text-right">
                        <Badge className={`text-xs ${cb.state === "CLOSED" ? "bg-green-500/20 text-green-700" : cb.state === "OPEN" ? "bg-red-500/20 text-red-700" : "bg-amber-500/20 text-amber-700"}`}>
                          {cb.state}
                        </Badge>
                      </div>
                    </div>
                  ))}
                  {Object.keys(health.circuitBreakers).length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-4">No circuit breaker activity yet</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Database className="w-4 h-4 text-blue-500" />
                  System Resources
                </CardTitle>
                <CardDescription>Memory usage and runtime information</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Heap Used</span>
                    <span className="font-medium">{health.memory.heapUsed}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Heap Total</span>
                    <span className="font-medium">{health.memory.heapTotal}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">RSS</span>
                    <span className="font-medium">{health.memory.rss}</span>
                  </div>
                  <Separator className="my-2" />
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Node.js Version</span>
                    <span className="font-medium">{health.node.version}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Platform</span>
                    <span className="font-medium">{health.node.platform}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Process ID</span>
                    <span className="font-medium">{health.node.pid}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Recent Requests</span>
                    <span className="font-medium">{health.metrics.recentRequestCount}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

interface AutomationStuckTask {
  id: string;
  title: string;
  status: string;
  retryCount: number;
  lastErrorAt: string | null;
  updatedAt: string | null;
  errorLog: string | null;
}

interface AutomationAgentHealth {
  id: string;
  label: string;
  description: string;
  status: "operational" | "cooling-down" | "offline";
  consecutiveFailures: number;
  pausedUntil: string | null;
  pausedAt: string | null;
  lastFailureAt: string | null;
  updatedAt: string | null;
  alertSnoozedUntil: string | null;
  alertSnoozedAt: string | null;
  alertSnoozedBy: string | null;
  alertSnoozeReason: string | null;
  stuckTasks: AutomationStuckTask[];
  recentEvents: AutomationCircuitEvent[];
  recentSnoozes: AutomationSnoozeHistoryEntry[];
}

interface AutomationCircuitEvent {
  id: string;
  transition: "open" | "recover" | string;
  alertSuppressed: boolean;
  consecutiveFailures: number;
  reason: string | null;
  createdAt: string | null;
}

interface AutomationSnoozeHistoryEntry {
  id: string;
  snoozedAt: string | null;
  snoozedUntil: string | null;
  durationMinutes: number;
  snoozedBy: string;
  reason: string | null;
  clearedAt: string | null;
  clearedBy: string | null;
  clearedReason: string | null;
  outcome: "active" | "cleared_early" | "expired";
}

function formatRequestedDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const remMin = minutes % 60;
  return remMin === 0 ? `${hrs}h` : `${hrs}h ${remMin}m`;
}

function formatEventTime(ts: string | null): string {
  if (!ts) return "—";
  const then = new Date(ts).getTime();
  const diffMs = Date.now() - then;
  if (diffMs < 0) return new Date(ts).toLocaleString();
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(ts).toLocaleDateString();
}

function formatTimeUntil(target: string | null): string {
  if (!target) return "—";
  const ms = new Date(target).getTime() - Date.now();
  if (ms <= 0) return "ready to retry";
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

// Canva integration removed — PIXEL now uses Gemini Imagen + OpenAI
// gpt-image-1 via pixel-image-agent. CanvaIntegrationBanner,
// ConnectCanvaPanel, ConnectCanvaPanelContainer, and the /api/canva/*
// server routes were all deleted.

function AutomationHealthPanel() {
  const { toast } = useToast();
  const { data, isLoading, refetch, isFetching } = useQuery<{
    agents: AutomationAgentHealth[];
    timestamp: string;
  }>({
    queryKey: ["/api/admin/automation-health"],
    queryFn: () =>
      fetch("/api/admin/automation-health").then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      }),
    refetchInterval: 15000,
    retry: 1,
  });

  const resetMutation = useMutation({
    mutationFn: async (agentId: string) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/automation-health/agents/${encodeURIComponent(agentId)}/reset`,
      );
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Circuit breaker reset", description: "Agent is operational again." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/automation-health"] });
    },
    onError: (err: any) => {
      toast({ title: "Reset failed", description: err?.message || "Could not reset", variant: "destructive" });
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/automation-health/tasks/${encodeURIComponent(taskId)}/retry`,
      );
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Task re-queued", description: "Circuit breaker reset and task set back to pending." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/automation-health"] });
    },
    onError: (err: any) => {
      toast({ title: "Retry failed", description: err?.message || "Could not retry task", variant: "destructive" });
    },
  });

  const snoozeMutation = useMutation({
    mutationFn: async ({ agentId, minutes, reason }: { agentId: string; minutes: number; reason?: string }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/automation-health/agents/${encodeURIComponent(agentId)}/snooze`,
        { minutes, reason },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      const label =
        vars.minutes >= 60
          ? `${Math.round(vars.minutes / 60)}h`
          : `${vars.minutes}m`;
      toast({
        title: "Alerts snoozed",
        description: `Trustee/email alerts paused for ${label}. Failures still logged.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/automation-health"] });
    },
    onError: (err: any) => {
      toast({ title: "Snooze failed", description: err?.message || "Could not snooze alerts", variant: "destructive" });
    },
  });

  const unsnoozeMutation = useMutation({
    mutationFn: async (agentId: string) => {
      const res = await apiRequest(
        "DELETE",
        `/api/admin/automation-health/agents/${encodeURIComponent(agentId)}/snooze`,
      );
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Snooze cleared", description: "Alerts will resume on the next failure." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/automation-health"] });
    },
    onError: (err: any) => {
      toast({ title: "Could not clear snooze", description: err?.message || "Try again", variant: "destructive" });
    },
  });

  const statusBadgeClass: Record<AutomationAgentHealth["status"], string> = {
    operational: "bg-green-500/20 text-green-700 border-green-500/30",
    "cooling-down": "bg-amber-500/20 text-amber-700 border-amber-500/30",
    offline: "bg-red-500/20 text-red-700 border-red-500/30",
  };

  const statusIcon = (status: AutomationAgentHealth["status"]) => {
    if (status === "operational") return <CheckCircle2 className="w-5 h-5 text-green-500" />;
    if (status === "cooling-down") return <Clock className="w-5 h-5 text-amber-500" />;
    return <XCircle className="w-5 h-5 text-red-500" />;
  };

  const statusLabel: Record<AutomationAgentHealth["status"], string> = {
    operational: "Operational",
    "cooling-down": "Cooling down",
    offline: "Offline",
  };

  return (
    <div className="space-y-6" data-testid="automation-health-panel">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-500" />
            Automation Health
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Live status of browser-automation agents (Rupa Health). Reset a tripped circuit or retry a stuck job in one click.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} data-testid="button-refresh-automation-health">
          {isFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
        </div>
      ) : !data ? (
        <Card className="border-red-500/20">
          <CardContent className="py-8 text-center">
            <AlertCircle className="w-10 h-10 mx-auto mb-3 text-red-400" />
            <p className="text-muted-foreground">Could not load automation health. Admin access required.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.agents.map((agent) => (
            <Card key={agent.id} className="border" data-testid={`card-automation-${agent.id}`}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {statusIcon(agent.status)}
                    <div>
                      <CardTitle className="text-base">{agent.label}</CardTitle>
                      <CardDescription className="text-xs mt-1">{agent.description}</CardDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {agent.alertSnoozedUntil && (
                      <Badge
                        className="text-xs border bg-blue-500/20 text-blue-700 border-blue-500/30 flex items-center gap-1"
                        data-testid={`snoozed-badge-${agent.id}`}
                        title={`Snoozed until ${new Date(agent.alertSnoozedUntil).toLocaleString()}${agent.alertSnoozedBy ? ` by ${agent.alertSnoozedBy}` : ""}${agent.alertSnoozeReason ? ` — ${agent.alertSnoozeReason}` : ""}`}
                      >
                        <BellOff className="w-3 h-3" />
                        Snoozed
                      </Badge>
                    )}
                    <Badge className={`text-xs border ${statusBadgeClass[agent.status]}`} data-testid={`status-${agent.id}`}>
                      {statusLabel[agent.status]}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Failures</p>
                    <p className={`font-semibold ${agent.consecutiveFailures > 0 ? "text-amber-600" : ""}`} data-testid={`failures-${agent.id}`}>
                      {agent.consecutiveFailures}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Next retry</p>
                    <p className="font-semibold" data-testid={`next-retry-${agent.id}`}>
                      {agent.status === "cooling-down" ? formatTimeUntil(agent.pausedUntil) : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wide">Last failure</p>
                    <p className="font-semibold text-xs">
                      {agent.lastFailureAt ? new Date(agent.lastFailureAt).toLocaleString() : "—"}
                    </p>
                  </div>
                </div>

                {(agent.status === "cooling-down" || agent.status === "offline") && (
                  <Alert className="border-amber-500/20 bg-amber-500/5">
                    <AlertTriangle className="w-4 h-4" />
                    <AlertTitle className="text-sm">Circuit breaker tripped</AlertTitle>
                    <AlertDescription className="text-xs">
                      {agent.status === "cooling-down"
                        ? `Paused after ${agent.consecutiveFailures} consecutive failures. Auto-resumes in ${formatTimeUntil(agent.pausedUntil)}.`
                        : `Paused after ${agent.consecutiveFailures} consecutive failures. Manual reset required.`}
                    </AlertDescription>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => resetMutation.mutate(agent.id)}
                        disabled={resetMutation.isPending && resetMutation.variables === agent.id}
                        data-testid={`button-reset-${agent.id}`}
                      >
                        {resetMutation.isPending && resetMutation.variables === agent.id ? (
                          <Loader2 className="w-3 h-3 mr-2 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3 mr-2" />
                        )}
                        Reset circuit breaker
                      </Button>
                      {!agent.alertSnoozedUntil && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => snoozeMutation.mutate({ agentId: agent.id, minutes: 60, reason: "Acknowledged from Automation Health panel" })}
                            disabled={snoozeMutation.isPending && snoozeMutation.variables?.agentId === agent.id}
                            data-testid={`button-acknowledge-${agent.id}`}
                            title="Acknowledge — mute follow-up alerts for 1h"
                          >
                            <Bell className="w-3 h-3 mr-2" />
                            Acknowledge (1h)
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => snoozeMutation.mutate({ agentId: agent.id, minutes: 240 })}
                            disabled={snoozeMutation.isPending && snoozeMutation.variables?.agentId === agent.id}
                            data-testid={`button-snooze-4h-${agent.id}`}
                          >
                            <BellOff className="w-3 h-3 mr-2" />
                            Snooze 4h
                          </Button>
                        </>
                      )}
                    </div>
                  </Alert>
                )}

                {agent.alertSnoozedUntil && (
                  <Alert className="border-blue-500/30 bg-blue-500/5" data-testid={`snooze-banner-${agent.id}`}>
                    <BellOff className="w-4 h-4" />
                    <AlertTitle className="text-sm">Alerts snoozed</AlertTitle>
                    <AlertDescription className="text-xs space-y-2">
                      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 mt-1">
                        <span className="text-muted-foreground uppercase tracking-wide text-[10px] font-medium">Until</span>
                        <span data-testid={`snooze-until-${agent.id}`}>
                          {new Date(agent.alertSnoozedUntil).toLocaleString()}{" "}
                          <span className="text-muted-foreground">({formatTimeUntil(agent.alertSnoozedUntil)} left)</span>
                        </span>
                        <span className="text-muted-foreground uppercase tracking-wide text-[10px] font-medium">By</span>
                        <span data-testid={`snooze-by-${agent.id}`} className={agent.alertSnoozedBy ? "font-medium" : "text-muted-foreground italic"}>
                          {agent.alertSnoozedBy || "unknown"}
                        </span>
                        <span className="text-muted-foreground uppercase tracking-wide text-[10px] font-medium">Reason</span>
                        <span data-testid={`snooze-reason-${agent.id}`} className={agent.alertSnoozeReason ? "" : "text-muted-foreground italic"}>
                          {agent.alertSnoozeReason || "no reason given"}
                        </span>
                      </div>
                      <p className="text-muted-foreground">
                        Repeated failures will still be logged but won't re-page on-call.
                      </p>
                    </AlertDescription>
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => unsnoozeMutation.mutate(agent.id)}
                        disabled={unsnoozeMutation.isPending && unsnoozeMutation.variables === agent.id}
                        data-testid={`button-unsnooze-${agent.id}`}
                      >
                        {unsnoozeMutation.isPending && unsnoozeMutation.variables === agent.id ? (
                          <Loader2 className="w-3 h-3 mr-2 animate-spin" />
                        ) : (
                          <Bell className="w-3 h-3 mr-2" />
                        )}
                        Resume alerts now
                      </Button>
                    </div>
                  </Alert>
                )}

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-medium">Stuck tasks</p>
                    <Badge variant="outline" className="text-xs">{agent.stuckTasks.length}</Badge>
                  </div>
                  {agent.stuckTasks.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-3 text-center border rounded-md">No stuck or failed jobs</p>
                  ) : (
                    <ScrollArea className="max-h-72 pr-2">
                      <div className="space-y-2">
                        {agent.stuckTasks.map((task) => (
                          <div
                            key={task.id}
                            className="border rounded-md p-3 space-y-2"
                            data-testid={`stuck-task-${task.id}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium truncate" title={task.title}>{task.title}</p>
                                <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] ${task.status === "failed" ? "border-red-500/30 text-red-600" : "border-amber-500/30 text-amber-600"}`}
                                  >
                                    {task.status}
                                  </Badge>
                                  <span>retries: {task.retryCount}</span>
                                  {task.lastErrorAt && (
                                    <span>last: {new Date(task.lastErrorAt).toLocaleString()}</span>
                                  )}
                                </div>
                              </div>
                              <Button
                                size="sm"
                                onClick={() => retryMutation.mutate(task.id)}
                                disabled={retryMutation.isPending && retryMutation.variables === task.id}
                                data-testid={`button-retry-${task.id}`}
                              >
                                {retryMutation.isPending && retryMutation.variables === task.id ? (
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                ) : (
                                  <RefreshCw className="w-3 h-3 mr-1" />
                                )}
                                Retry now
                              </Button>
                            </div>
                            {task.errorLog && (
                              <pre className="text-[10px] bg-muted/50 rounded p-2 overflow-x-auto whitespace-pre-wrap line-clamp-4">
                                {task.errorLog}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  )}
                </div>

                <div data-testid={`recent-events-${agent.id}`}>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-medium">Recent events</p>
                    <Badge variant="outline" className="text-xs">
                      {agent.recentEvents?.length ?? 0}
                    </Badge>
                  </div>
                  {!agent.recentEvents || agent.recentEvents.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-3 text-center border rounded-md">
                      No recent open or recover events
                    </p>
                  ) : (
                    <ul className="space-y-1.5 border rounded-md p-2">
                      {agent.recentEvents.map((ev) => {
                        const isOpen = ev.transition === "open";
                        return (
                          <li
                            key={ev.id}
                            className={`flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded ${
                              ev.alertSuppressed ? "bg-muted/40" : ""
                            }`}
                            data-testid={`event-${ev.id}`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {isOpen ? (
                                <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                              )}
                              <Badge
                                variant="outline"
                                className={`text-[10px] shrink-0 ${
                                  isOpen
                                    ? "border-red-500/30 text-red-600"
                                    : "border-green-500/30 text-green-600"
                                }`}
                              >
                                {isOpen ? "Tripped" : "Recovered"}
                              </Badge>
                              {ev.alertSuppressed && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] shrink-0 border-blue-500/30 text-blue-600 bg-blue-500/5 flex items-center gap-1"
                                  title="Alert was muted by an active snooze window"
                                  data-testid={`event-suppressed-${ev.id}`}
                                >
                                  <BellOff className="w-2.5 h-2.5" />
                                  Alert muted
                                </Badge>
                              )}
                              {ev.reason && (
                                <span
                                  className="text-muted-foreground truncate"
                                  title={ev.reason}
                                >
                                  {ev.reason}
                                </span>
                              )}
                            </div>
                            <span
                              className="text-muted-foreground shrink-0 tabular-nums"
                              title={ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ""}
                            >
                              {formatEventTime(ev.createdAt)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div data-testid={`snooze-history-${agent.id}`}>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-medium">Snooze history</p>
                    <Badge variant="outline" className="text-xs">
                      {agent.recentSnoozes?.length ?? 0}
                    </Badge>
                  </div>
                  {!agent.recentSnoozes || agent.recentSnoozes.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-3 text-center border rounded-md">
                      No snoozes recorded for this agent
                    </p>
                  ) : (
                    <ul className="space-y-1.5 border rounded-md p-2">
                      {agent.recentSnoozes.map((s) => {
                        const outcomeMeta =
                          s.outcome === "active"
                            ? { label: "Active", cls: "border-blue-500/30 text-blue-600" }
                            : s.outcome === "cleared_early"
                              ? { label: "Cleared early", cls: "border-amber-500/30 text-amber-600" }
                              : { label: "Expired", cls: "border-muted-foreground/30 text-muted-foreground" };
                        const tooltip = [
                          s.snoozedAt ? `Set: ${new Date(s.snoozedAt).toLocaleString()}` : null,
                          s.snoozedUntil ? `Until: ${new Date(s.snoozedUntil).toLocaleString()}` : null,
                          `By: ${s.snoozedBy}`,
                          `Requested: ${formatRequestedDuration(s.durationMinutes)}`,
                          s.reason ? `Reason: ${s.reason}` : null,
                          s.clearedAt ? `Cleared: ${new Date(s.clearedAt).toLocaleString()}${s.clearedBy ? ` by ${s.clearedBy}` : ""}` : null,
                          s.clearedReason ? `Clear reason: ${s.clearedReason}` : null,
                        ]
                          .filter(Boolean)
                          .join("\n");
                        return (
                          <li
                            key={s.id}
                            className="flex flex-col gap-1 text-xs px-2 py-1.5 rounded"
                            data-testid={`snooze-history-entry-${s.id}`}
                            title={tooltip}
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <BellOff className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] shrink-0 ${outcomeMeta.cls}`}
                                  data-testid={`snooze-outcome-${s.id}`}
                                >
                                  {outcomeMeta.label}
                                </Badge>
                                <span
                                  className="font-medium truncate"
                                  data-testid={`snooze-by-history-${s.id}`}
                                >
                                  {s.snoozedBy}
                                </span>
                                <span className="text-muted-foreground shrink-0">
                                  for {formatRequestedDuration(s.durationMinutes)}
                                </span>
                              </div>
                              <span
                                className="text-muted-foreground shrink-0 tabular-nums"
                                title={s.snoozedAt ? new Date(s.snoozedAt).toLocaleString() : ""}
                              >
                                {formatEventTime(s.snoozedAt)}
                              </span>
                            </div>
                            {s.reason && (
                              <p
                                className="text-muted-foreground truncate pl-5"
                                title={s.reason}
                                data-testid={`snooze-reason-history-${s.id}`}
                              >
                                “{s.reason}”
                              </p>
                            )}
                            {s.outcome === "cleared_early" && (s.clearedBy || s.clearedReason) && (
                              <p className="text-muted-foreground pl-5 text-[11px]">
                                Cleared{s.clearedBy ? ` by ${s.clearedBy}` : ""}
                                {s.clearedReason ? ` — ${s.clearedReason}` : ""}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

interface UserSyncResult {
  success: boolean;
  message: string;
  imported: number;
  updated: number;
  skipped: number;
  errors: string[];
  details: Array<{
    email: string;
    wpUsername: string;
    role: string;
    status: "imported" | "updated" | "skipped" | "error";
    reason?: string;
  }>;
}

interface DashboardStats {
  totalMembers: number;
  totalDoctors: number;
  totalClinics: number;
  totalOrders: number;
  totalProducts: number;
  totalModules: number;
  totalQuizzes: number;
  recentSignups: number;
  activeUsers: number;
}

interface RecentMember {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  createdAt: string;
}

export default function AdminDashboardPage() {
  const { toast } = useToast();
  const [syncResult, setSyncResult] = useState<UserSyncResult | null>(null);
  const [wpRoles, setWpRoles] = useState<any>(null);
  const [pushConfirmOpen, setPushConfirmOpen] = useState<string | null>(null);

  const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useQuery<DashboardStats>({
    queryKey: ["/api/admin/stats"],
  });

  const { data: recentMembers = [], isLoading: membersLoading } = useQuery<RecentMember[]>({
    queryKey: ["/api/admin/recent-members"],
  });

  const { data: modules = [] } = useQuery<TrainingModule[]>({
    queryKey: ["/api/training/modules"],
  });

  const { data: quizzes = [] } = useQuery<Quiz[]>({
    queryKey: ["/api/quizzes"],
  });

  const { data: proposalData, isLoading: proposalsLoading } = useQuery<{ proposals: UiRefactorProposal[], count: number }>({
    queryKey: ["/api/sentinel/ui-proposals"],
  });
  const uiProposals = (proposalData?.proposals || []).filter(p => p.status === 'pending');

  const { data: adminPayments, isLoading: adminPaymentsLoading } = useQuery<{ payments: Payment[], total: number }>({
    queryKey: ["/api/admin/payments"],
  });

  const { data: paymentSummary } = useQuery<{
    totalRevenue: number;
    totalTransactions: number;
    monthlyRevenue: number;
    monthlyTransactions: number;
    weeklyRevenue: number;
    weeklyTransactions: number;
    failedTransactions: number;
    pendingTransactions: number;
  }>({
    queryKey: ["/api/admin/payments/summary"],
  });

  const syncUsersMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/admin/sync-users");
      return response.json() as Promise<UserSyncResult>;
    },
    onSuccess: (result) => {
      setSyncResult(result);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/recent-members"] });
      toast({
        title: "User Sync Complete",
        description: result.message,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync users from WordPress",
        variant: "destructive",
      });
    },
  });

  const syncProductsMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/admin/sync-wordpress");
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      toast({
        title: "Product Sync Complete",
        description: `Synced ${result.counts?.products || 0} products and ${result.counts?.categories || 0} categories`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync products from WordPress",
        variant: "destructive",
      });
    },
  });

  const fullSyncMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/sync/full");
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/recent-members"] });
      toast({
        title: "Full Sync Complete",
        description: `Synced ${result.products} products, ${result.users?.imported || 0} users`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Sync Failed",
        description: error.message || "Failed to sync from WordPress",
        variant: "destructive",
      });
    },
  });

  const { data: mirrorStats, isLoading: mirrorLoading, refetch: refetchMirror } = useQuery<any>({
    queryKey: ["/api/admin/wp-mirror-stats"],
    staleTime: 60000,
  });

  const { data: syncTracking } = useQuery<any>({
    queryKey: ["/api/admin/sync-tracking"],
    staleTime: 30000,
  });

  const { data: syncConflicts = [] } = useQuery<any[]>({
    queryKey: ["/api/admin/sync-conflicts"],
    staleTime: 30000,
  });

  const pushUsersMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/admin/push-all-users-to-wordpress");
      return response.json();
    },
    onSuccess: (result) => {
      setPushConfirmOpen(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/wp-mirror-stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sync-tracking"] });
      toast({ title: "Push Users Started", description: result.message });
    },
    onError: (error: any) => {
      toast({ title: "Push Failed", description: error.message, variant: "destructive" });
    },
  });

  const pushProductsMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/admin/push-all-products-to-wordpress");
      return response.json();
    },
    onSuccess: (result) => {
      setPushConfirmOpen(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/wp-mirror-stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sync-tracking"] });
      toast({ title: "Push Products Started", description: result.message });
    },
    onError: (error: any) => {
      toast({ title: "Push Failed", description: error.message, variant: "destructive" });
    },
  });

  const resolveConflictMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest("POST", `/api/admin/sync-conflicts/${id}/resolve`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sync-conflicts"] });
      toast({ title: "Conflict Resolved" });
    },
  });

  const discoverRolesMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("GET", "/api/admin/wp-roles");
      return response.json();
    },
    onSuccess: (result) => {
      setWpRoles(result);
      toast({
        title: "WordPress Roles Discovered",
        description: `Found ${result.discoveredRoles?.length || 0} roles`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Discovery Failed",
        description: error.message || "Failed to discover WordPress roles",
        variant: "destructive",
      });
    },
  });

  const approveProposalMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest("POST", `/api/sentinel/ui-proposals/${id}/approve`);
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/ui-proposals"] });
      toast({
        title: "Proposal Approved",
        description: result.message,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Approval Failed",
        description: error.message || "Failed to approve proposal",
        variant: "destructive",
      });
    },
  });

  const rejectProposalMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest("POST", `/api/sentinel/ui-proposals/${id}/reject`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/ui-proposals"] });
      toast({
        title: "Proposal Rejected",
        description: "The UI refactor proposal has been rejected.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Rejection Failed",
        description: error.message || "Failed to reject proposal",
        variant: "destructive",
      });
    },
  });

  const statCards = [
    { label: "Total Members", value: stats?.totalMembers || 0, icon: Users, color: "text-blue-600" },
    { label: "Doctors", value: stats?.totalDoctors || 0, icon: Activity, color: "text-cyan-600" },
    { label: "Clinics", value: stats?.totalClinics || 0, icon: Building2, color: "text-purple-600" },
    { label: "Products", value: stats?.totalProducts || 0, icon: Package, color: "text-orange-600" },
    { label: "Training Modules", value: stats?.totalModules || modules.length, icon: BookOpen, color: "text-cyan-600" },
    { label: "Quizzes", value: stats?.totalQuizzes || quizzes.length, icon: GraduationCap, color: "text-pink-600" },
    { label: "Orders", value: stats?.totalOrders || 0, icon: ShoppingCart, color: "text-amber-600" },
    { label: "Recent Signups (7d)", value: stats?.recentSignups || 0, icon: UserPlus, color: "text-cyan-600" },
  ];

  const getRoleBadge = (role: string) => {
    switch (role) {
      case "admin": return <Badge variant="destructive">Admin</Badge>;
      case "doctor": return <Badge>Doctor</Badge>;
      case "clinic": return <Badge variant="secondary">Clinic</Badge>;
      default: return <Badge variant="outline">Member</Badge>;
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold" data-testid="text-page-title">Admin Dashboard</h1>
          <p className="text-muted-foreground mt-1">
            Monitor platform activity, member signups, and training progress
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RoleToggle currentRole="admin" />
          <Button 
            variant="outline" 
            className="bg-green-50 border-green-500/40 text-green-700 hover:bg-green-100"
            onClick={() => fullSyncMutation.mutate()}
            disabled={fullSyncMutation.isPending}
            data-testid="button-sync-wp"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${fullSyncMutation.isPending ? "animate-spin" : ""}`} />
            {fullSyncMutation.isPending ? "Syncing..." : "Sync WP"}
          </Button>
          <Button variant="outline" onClick={() => refetchStats()} data-testid="button-refresh-stats">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {statCards.map((stat, i) => (
          <Card key={i} data-testid={`card-stat-${stat.label.toLowerCase().replace(/\s+/g, '-')}`}>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {stat.label}
              </CardTitle>
              <stat.icon className={`h-4 w-4 ${stat.color}`} />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {statsLoading ? "..." : stat.value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="members" className="space-y-4">
        <TabsList>
          <TabsTrigger value="members" data-testid="tab-members">
            <Users className="h-4 w-4 mr-2" />
            Members
          </TabsTrigger>
          <TabsTrigger value="training" data-testid="tab-training">
            <GraduationCap className="h-4 w-4 mr-2" />
            Training
          </TabsTrigger>
          <TabsTrigger value="activity" data-testid="tab-activity">
            <Activity className="h-4 w-4 mr-2" />
            Activity
          </TabsTrigger>
          <TabsTrigger value="wordpress-sync" data-testid="tab-wordpress-sync">
            <Download className="h-4 w-4 mr-2" />
            WordPress Sync
          </TabsTrigger>
          <TabsTrigger value="wordpress" data-testid="tab-wordpress" className="bg-blue-500/10 text-blue-400 data-[state=active]:bg-blue-500/30">
            <RefreshCw className="h-4 w-4 mr-2" />
            WordPress Mirror
          </TabsTrigger>
          <TabsTrigger value="payments" data-testid="tab-payments" className="bg-green-500/10 text-green-600 data-[state=active]:bg-green-500/30">
            <DollarSign className="h-4 w-4 mr-2" />
            Payments
          </TabsTrigger>
          <TabsTrigger value="ui-evolutions" data-testid="tab-ui-evolutions">
            <Palette className="h-4 w-4 mr-2" />
            UI Evolutions
          </TabsTrigger>
          <TabsTrigger value="member-management" data-testid="tab-member-management" className="bg-emerald-500/10 text-emerald-400 data-[state=active]:bg-emerald-500/30">
            <Stethoscope className="h-4 w-4 mr-2" />
            Member Management
          </TabsTrigger>
          <TabsTrigger value="woo-orders" data-testid="tab-woo-orders" className="bg-amber-500/10 text-amber-600 data-[state=active]:bg-amber-500/30">
            <ShoppingCart className="h-4 w-4 mr-2" />
            WooCommerce Orders
          </TabsTrigger>
          <TabsTrigger value="system-health" data-testid="tab-system-health">
            <Server className="h-4 w-4 mr-2" />
            System Health
          </TabsTrigger>
          <TabsTrigger value="automation-health" data-testid="tab-automation-health">
            <Zap className="h-4 w-4 mr-2" />
            Automation Health
          </TabsTrigger>
          <TabsTrigger value="cross-division" data-testid="tab-cross-division" className="bg-purple-500/10 text-purple-400 data-[state=active]:bg-purple-500/30">
            <Activity className="h-4 w-4 mr-2" />
            Cross-Division
          </TabsTrigger>
        </TabsList>

        <TabsContent value="members" className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-medium">Member Overview</h3>
            <Button variant="outline" asChild data-testid="button-view-all-members">
              <a href="/admin/members">
                <Users className="h-4 w-4 mr-2" />
                View Full Roster
              </a>
            </Button>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="h-5 w-5" />
                Recent Member Signups
              </CardTitle>
              <CardDescription>
                New members who joined in the last 30 days
              </CardDescription>
            </CardHeader>
            <CardContent>
              {membersLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="flex items-center gap-4 animate-pulse">
                      <div className="h-10 w-10 rounded-full bg-muted"></div>
                      <div className="flex-1 space-y-2">
                        <div className="h-4 bg-muted rounded w-1/3"></div>
                        <div className="h-3 bg-muted rounded w-1/4"></div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : recentMembers.length > 0 ? (
                <div className="space-y-3">
                  {recentMembers.map((member) => (
                    <div key={member.id} className="flex items-center justify-between gap-4 p-3 rounded-md border" data-testid={`row-member-${member.id}`}>
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <Users className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium">
                            {member.firstName || member.lastName 
                              ? `${member.firstName || ''} ${member.lastName || ''}`.trim()
                              : member.email?.split('@')[0] || 'Unknown'}
                          </p>
                          <p className="text-sm text-muted-foreground">{member.email}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {getRoleBadge(member.role)}
                        <span className="text-xs text-muted-foreground">
                          {new Date(member.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No recent signups to display</p>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Doctors</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-cyan-600">{stats?.totalDoctors || 0}</div>
                <p className="text-xs text-muted-foreground mt-1">Active practitioners</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Clinics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-purple-600">{stats?.totalClinics || 0}</div>
                <p className="text-xs text-muted-foreground mt-1">Registered clinics</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Members</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-blue-600">{stats?.totalMembers || 0}</div>
                <p className="text-xs text-muted-foreground mt-1">Total association members</p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="training" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BookOpen className="h-5 w-5" />
                  Training Modules
                </CardTitle>
                <CardDescription>
                  Available training content
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {modules.slice(0, 5).map((module) => (
                    <div key={module.id} className="flex items-center justify-between p-2 rounded border">
                      <div>
                        <p className="font-medium text-sm">{module.title}</p>
                        <p className="text-xs text-muted-foreground">{module.category}</p>
                      </div>
                      <Badge variant="outline">{module.difficulty}</Badge>
                    </div>
                  ))}
                  {modules.length === 0 && (
                    <p className="text-center text-muted-foreground py-4">No modules yet</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <GraduationCap className="h-5 w-5" />
                  Quizzes
                </CardTitle>
                <CardDescription>
                  Available assessments
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {quizzes.slice(0, 5).map((quiz) => (
                    <div key={quiz.id} className="flex items-center justify-between p-2 rounded border">
                      <div>
                        <p className="font-medium text-sm">{quiz.title}</p>
                        <p className="text-xs text-muted-foreground">{quiz.questionsCount} questions</p>
                      </div>
                      <Badge variant="outline">Pass: {quiz.passingScore}%</Badge>
                    </div>
                  ))}
                  {quizzes.length === 0 && (
                    <p className="text-center text-muted-foreground py-4">No quizzes yet</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5" />
                Training Progress Overview
              </CardTitle>
              <CardDescription>
                Overall member training completion rates
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8 text-muted-foreground">
                <TrendingUp className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Training analytics will appear here as members complete modules</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="h-5 w-5" />
                Recent Activity
              </CardTitle>
              <CardDescription>
                Platform-wide activity feed
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8 text-muted-foreground">
                <Activity className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Activity tracking will show logins, purchases, quiz completions, and more</p>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShoppingCart className="h-5 w-5" />
                  Order Summary
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Orders</span>
                    <span className="font-medium">{stats?.totalOrders || 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Products in Catalog</span>
                    <span className="font-medium">{stats?.totalProducts || 0}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Content Summary
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Training Modules</span>
                    <span className="font-medium">{modules.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Quizzes</span>
                    <span className="font-medium">{quizzes.length}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="wordpress-sync" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Import WordPress Users
                </CardTitle>
                <CardDescription>
                  Sync all members, doctors, healers, and admins from your WordPress site
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="text-sm text-muted-foreground space-y-2">
                  <p>This will import all users from forgottenformula.com:</p>
                  <ul className="list-disc list-inside space-y-1 ml-2">
                    <li>WordPress administrators become Admins</li>
                    <li>Doctors and healers become Doctors</li>
                    <li>Clinic owners become Clinics</li>
                    <li>All other users become Members</li>
                  </ul>
                  <p className="text-xs">Existing users will be updated, not duplicated.</p>
                </div>
                <Button 
                  onClick={() => syncUsersMutation.mutate()}
                  disabled={syncUsersMutation.isPending}
                  data-testid="button-sync-users"
                >
                  {syncUsersMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Importing Users...
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4 mr-2" />
                      Import All WordPress Users
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5" />
                  Sync Products & Categories
                </CardTitle>
                <CardDescription>
                  Update products and categories from WooCommerce
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="text-sm text-muted-foreground space-y-2">
                  <p>Syncs all products from your WooCommerce store:</p>
                  <ul className="list-disc list-inside space-y-1 ml-2">
                    <li>Product names, descriptions, and images</li>
                    <li>Pricing (retail, wholesale, doctor)</li>
                    <li>Stock status and availability</li>
                    <li>Categories and organization</li>
                  </ul>
                </div>
                <Button 
                  onClick={() => syncProductsMutation.mutate()}
                  disabled={syncProductsMutation.isPending}
                  variant="outline"
                  data-testid="button-sync-products"
                >
                  {syncProductsMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Syncing Products...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Sync Products & Categories
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
          </div>

          {syncResult && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {syncResult.success ? (
                    <CheckCircle className="h-5 w-5 text-cyan-600" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-red-600" />
                  )}
                  User Import Results
                </CardTitle>
                <CardDescription>{syncResult.message}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="text-center p-4 rounded-md bg-cyan-50 dark:bg-cyan-950/30">
                    <div className="text-2xl font-bold text-cyan-600">{syncResult.imported}</div>
                    <div className="text-sm text-muted-foreground">New Users Imported</div>
                  </div>
                  <div className="text-center p-4 rounded-md bg-blue-50 dark:bg-blue-950/30">
                    <div className="text-2xl font-bold text-blue-600">{syncResult.updated}</div>
                    <div className="text-sm text-muted-foreground">Users Updated</div>
                  </div>
                  <div className="text-center p-4 rounded-md bg-amber-50 dark:bg-amber-950/30">
                    <div className="text-2xl font-bold text-amber-600">{syncResult.skipped}</div>
                    <div className="text-sm text-muted-foreground">Skipped</div>
                  </div>
                </div>

                {syncResult.errors.length > 0 && (
                  <div className="p-4 rounded-md bg-red-50 dark:bg-red-950/30">
                    <h4 className="font-medium text-red-600 mb-2">Errors ({syncResult.errors.length})</h4>
                    <ul className="text-sm space-y-1">
                      {syncResult.errors.slice(0, 5).map((error, i) => (
                        <li key={i} className="text-red-600">{error}</li>
                      ))}
                      {syncResult.errors.length > 5 && (
                        <li className="text-muted-foreground">...and {syncResult.errors.length - 5} more</li>
                      )}
                    </ul>
                  </div>
                )}

                {syncResult.details.length > 0 && (
                  <div>
                    <h4 className="font-medium mb-2">Import Details</h4>
                    <ScrollArea className="h-64 rounded-md border">
                      <div className="p-4 space-y-2">
                        {syncResult.details.map((detail, i) => (
                          <div key={i} className="flex items-center justify-between gap-4 p-2 rounded border text-sm">
                            <div className="flex items-center gap-2 min-w-0">
                              {detail.status === "imported" && <CheckCircle className="h-4 w-4 text-cyan-600 shrink-0" />}
                              {detail.status === "updated" && <RefreshCw className="h-4 w-4 text-blue-600 shrink-0" />}
                              {detail.status === "skipped" && <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />}
                              {detail.status === "error" && <XCircle className="h-4 w-4 text-red-600 shrink-0" />}
                              <span className="truncate">{detail.email}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <Badge variant="outline" className="text-xs">{detail.role}</Badge>
                              {detail.reason && (
                                <span className="text-xs text-muted-foreground">{detail.reason}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* WordPress Role Discovery */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Activity className="h-5 w-5" />
                WordPress Role Discovery
              </CardTitle>
              <CardDescription>
                Investigate actual WordPress roles and pricing settings
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="text-sm text-muted-foreground">
                <p>Discover all roles and pricing metadata from WordPress to ensure correct mapping.</p>
              </div>
              <Button 
                onClick={() => discoverRolesMutation.mutate()}
                disabled={discoverRolesMutation.isPending}
                variant="secondary"
                data-testid="button-discover-roles"
              >
                {discoverRolesMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Discovering...
                  </>
                ) : (
                  <>
                    <Activity className="h-4 w-4 mr-2" />
                    Discover WordPress Roles
                  </>
                )}
              </Button>

              {wpRoles && (
                <div className="mt-4 space-y-4">
                  {wpRoles.discoveredRoles && wpRoles.discoveredRoles.length > 0 && (
                    <div>
                      <h4 className="font-medium mb-2">Discovered Roles</h4>
                      <div className="flex flex-wrap gap-2">
                        {wpRoles.discoveredRoles.map((role: string, i: number) => (
                          <Badge key={i} variant="outline">{role}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {wpRoles.pricingMetaKeys && wpRoles.pricingMetaKeys.length > 0 && (
                    <div>
                      <h4 className="font-medium mb-2">Pricing Meta Keys</h4>
                      <div className="flex flex-wrap gap-2">
                        {wpRoles.pricingMetaKeys.map((key: string, i: number) => (
                          <Badge key={i} variant="secondary">{key}</Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {wpRoles.wcCustomers && wpRoles.wcCustomers.length > 0 && (
                    <div>
                      <h4 className="font-medium mb-2">Sample Customers ({wpRoles.wcCustomers.length})</h4>
                      <ScrollArea className="h-48 rounded-md border">
                        <div className="p-4 space-y-2">
                          {wpRoles.wcCustomers.slice(0, 20).map((c: any, i: number) => (
                            <div key={i} className="flex items-center justify-between gap-2 text-sm">
                              <span className="truncate">{c.email || c.username}</span>
                              <Badge variant="outline">{c.role || 'customer'}</Badge>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    </div>
                  )}

                  {wpRoles.wpUsers && wpRoles.wpUsers.length > 0 && (
                    <div>
                      <h4 className="font-medium mb-2">WordPress Users ({wpRoles.wpUsers.length})</h4>
                      <ScrollArea className="h-64 rounded-md border">
                        <div className="p-4 space-y-2">
                          {wpRoles.wpUsers.map((u: any, i: number) => (
                            <div key={i} className="flex items-center justify-between gap-2 text-sm p-2 rounded border">
                              <div className="flex flex-col min-w-0">
                                <span className="font-medium truncate">{u.username}</span>
                                <span className="text-xs text-muted-foreground truncate">{u.email}</span>
                              </div>
                              <div className="flex flex-wrap gap-1 shrink-0">
                                {u.roles?.map((role: string, j: number) => (
                                  <Badge key={j} variant="outline" className="text-xs">{role}</Badge>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    </div>
                  )}

                  {wpRoles.errors && wpRoles.errors.length > 0 && (
                    <div className="p-4 rounded-md bg-red-50 dark:bg-red-950/30">
                      <h4 className="font-medium text-red-600 mb-2">Errors</h4>
                      <ul className="text-sm space-y-1">
                        {wpRoles.errors.map((error: string, i: number) => (
                          <li key={i} className="text-red-600">{error}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {wpRoles.sampleProductMeta && (
                    <div>
                      <h4 className="font-medium mb-2">Sample Product Meta: {wpRoles.sampleProductMeta.name}</h4>
                      <ScrollArea className="h-48 rounded-md border">
                        <pre className="p-4 text-xs">
                          {JSON.stringify(wpRoles.sampleProductMeta.meta_data, null, 2)}
                        </pre>
                      </ScrollArea>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="wordpress" className="space-y-4">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-xl font-bold">WordPress Mirror Dashboard</h2>
              <p className="text-sm text-muted-foreground">Bidirectional sync between App and forgottenformula.com</p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => { refetchMirror(); queryClient.invalidateQueries({ queryKey: ["/api/admin/sync-tracking"] }); queryClient.invalidateQueries({ queryKey: ["/api/admin/sync-conflicts"] }); }}
                disabled={mirrorLoading}
              >
                {mirrorLoading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <RefreshCw className="h-4 w-4 mr-1" />}
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.open('https://forgottenformula.com/wp-admin', '_blank')}
              >
                <ExternalLink className="h-4 w-4 mr-1" />
                WP Admin
              </Button>
            </div>
          </div>

          {syncConflicts.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Sync Conflicts Detected</AlertTitle>
              <AlertDescription>
                {syncConflicts.length} record(s) were modified in both systems since last sync. Review and resolve below.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <Card className="border-blue-500/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-400" />
                  Users
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex justify-between items-center mb-3">
                  <div className="text-center">
                    <p className="text-2xl font-bold">{mirrorStats?.local?.users ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">App</p>
                  </div>
                  <ArrowLeftRight className="h-4 w-4 text-muted-foreground" />
                  <div className="text-center">
                    <p className="text-2xl font-bold">{mirrorStats?.wordpress?.users?.total ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">WordPress</p>
                  </div>
                </div>
                {syncTracking?.users && (
                  <div className="text-xs text-muted-foreground space-y-1 border-t pt-2">
                    {syncTracking.users.lastPulled && (
                      <div className="flex items-center gap-1"><ArrowDownLeft className="h-3 w-3 text-green-400" /> Pulled: {new Date(syncTracking.users.lastPulled).toLocaleDateString()}</div>
                    )}
                    {syncTracking.users.lastPushed && (
                      <div className="flex items-center gap-1"><ArrowUpRight className="h-3 w-3 text-blue-400" /> Pushed: {new Date(syncTracking.users.lastPushed).toLocaleDateString()}</div>
                    )}
                    {syncTracking.users.conflicts > 0 && (
                      <div className="flex items-center gap-1 text-red-400"><AlertTriangle className="h-3 w-3" /> {syncTracking.users.conflicts} conflicts</div>
                    )}
                  </div>
                )}
                <div className="flex gap-2 mt-3">
                  <Button size="sm" variant="outline" className="flex-1 text-xs" onClick={() => syncUsersMutation.mutate()} disabled={syncUsersMutation.isPending}>
                    <ArrowDownLeft className="h-3 w-3 mr-1" /> Pull
                  </Button>
                  <Dialog open={pushConfirmOpen === 'users'} onOpenChange={(open) => setPushConfirmOpen(open ? 'users' : null)}>
                    <DialogTrigger asChild>
                      <Button size="sm" variant="outline" className="flex-1 text-xs">
                        <ArrowUpRight className="h-3 w-3 mr-1" /> Push
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Push Users to WordPress</DialogTitle>
                        <DialogDescription>This will push all unsynced local users to WordPress. Users already synced will be skipped.</DialogDescription>
                      </DialogHeader>
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setPushConfirmOpen(null)}>Cancel</Button>
                        <Button onClick={() => pushUsersMutation.mutate()} disabled={pushUsersMutation.isPending}>
                          {pushUsersMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                          Confirm Push
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardContent>
            </Card>

            <Card className="border-blue-500/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Package className="h-4 w-4 text-blue-400" />
                  Products
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex justify-between items-center mb-3">
                  <div className="text-center">
                    <p className="text-2xl font-bold">{mirrorStats?.local?.products ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">App</p>
                  </div>
                  <ArrowLeftRight className="h-4 w-4 text-muted-foreground" />
                  <div className="text-center">
                    <p className="text-2xl font-bold">{mirrorStats?.wordpress?.products ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">WooCommerce</p>
                  </div>
                </div>
                {syncTracking?.products && (
                  <div className="text-xs text-muted-foreground space-y-1 border-t pt-2">
                    {syncTracking.products.lastPulled && (
                      <div className="flex items-center gap-1"><ArrowDownLeft className="h-3 w-3 text-green-400" /> Pulled: {new Date(syncTracking.products.lastPulled).toLocaleDateString()}</div>
                    )}
                    {syncTracking.products.lastPushed && (
                      <div className="flex items-center gap-1"><ArrowUpRight className="h-3 w-3 text-blue-400" /> Pushed: {new Date(syncTracking.products.lastPushed).toLocaleDateString()}</div>
                    )}
                    {syncTracking.products.conflicts > 0 && (
                      <div className="flex items-center gap-1 text-red-400"><AlertTriangle className="h-3 w-3" /> {syncTracking.products.conflicts} conflicts</div>
                    )}
                  </div>
                )}
                <div className="flex gap-2 mt-3">
                  <Button size="sm" variant="outline" className="flex-1 text-xs" onClick={() => syncProductsMutation.mutate()} disabled={syncProductsMutation.isPending}>
                    <ArrowDownLeft className="h-3 w-3 mr-1" /> Pull
                  </Button>
                  <Dialog open={pushConfirmOpen === 'products'} onOpenChange={(open) => setPushConfirmOpen(open ? 'products' : null)}>
                    <DialogTrigger asChild>
                      <Button size="sm" variant="outline" className="flex-1 text-xs">
                        <ArrowUpRight className="h-3 w-3 mr-1" /> Push
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Push Products to WooCommerce</DialogTitle>
                        <DialogDescription>This will push local product changes back to WooCommerce. Only products with a WooCommerce ID will be updated.</DialogDescription>
                      </DialogHeader>
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setPushConfirmOpen(null)}>Cancel</Button>
                        <Button onClick={() => pushProductsMutation.mutate()} disabled={pushProductsMutation.isPending}>
                          {pushProductsMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                          Confirm Push
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardContent>
            </Card>

            <Card className="border-blue-500/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-blue-400" />
                  Orders
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex justify-between items-center mb-3">
                  <div className="text-center">
                    <p className="text-2xl font-bold">{mirrorStats?.wordpress?.orders ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">WooCommerce</p>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground border-t pt-2">
                  <p>Orders are managed directly in WooCommerce. Use the webhook receiver to get real-time order notifications.</p>
                </div>
                <div className="mt-3">
                  <Button size="sm" variant="outline" className="w-full text-xs" onClick={() => window.open('https://forgottenformula.com/wp-admin/edit.php?post_type=shop_order', '_blank')}>
                    <ExternalLink className="h-3 w-3 mr-1" /> View in WooCommerce
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="border-blue-500/20 bg-blue-500/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-blue-400" />
                Sync Status Panel
              </CardTitle>
              <CardDescription>Per-entity synchronization status and timestamps</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                {["users", "products", "categories", "clinics", "content"].map((type) => {
                  const tracking = syncTracking?.[type];
                  return (
                    <div key={type} className="rounded-lg border p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm capitalize">{type}</span>
                        {tracking?.conflicts > 0 ? (
                          <Badge variant="destructive" className="text-xs">{tracking.conflicts} conflicts</Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs bg-green-500/10 text-green-400 border-green-500/20">In Sync</Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground space-y-1">
                        <div className="flex justify-between">
                          <span>Last Pull:</span>
                          <span>{tracking?.lastPulled ? new Date(tracking.lastPulled).toLocaleString() : "Never"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Last Push:</span>
                          <span>{tracking?.lastPushed ? new Date(tracking.lastPushed).toLocaleString() : "Never"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tracked:</span>
                          <span>{tracking?.total ?? 0} entities</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {syncConflicts.length > 0 && (
            <Card className="border-red-500/20 bg-red-500/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-red-400" />
                  Conflict Resolution
                </CardTitle>
                <CardDescription>Records modified in both systems since last sync</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {syncConflicts.map((conflict: any) => (
                    <div key={conflict.id} className="flex items-center justify-between p-3 rounded-lg border border-red-500/20">
                      <div>
                        <p className="text-sm font-medium capitalize">{conflict.entityType} #{conflict.entityId || conflict.wpEntityId}</p>
                        <p className="text-xs text-muted-foreground">{conflict.conflictDetails || "Modified in both systems"}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => resolveConflictMutation.mutate(conflict.id)}
                        disabled={resolveConflictMutation.isPending}
                      >
                        <Check className="h-3 w-3 mr-1" />
                        Resolve
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="border-blue-500/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <ArrowLeftRight className="h-4 w-4 text-blue-400" />
                Quick Actions
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                <Button variant="outline" className="h-auto py-3 flex-col gap-1" onClick={() => fullSyncMutation.mutate()} disabled={fullSyncMutation.isPending}>
                  {fullSyncMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowDownLeft className="h-5 w-5 text-green-400" />}
                  <span className="text-xs">Full Pull Sync</span>
                </Button>
                <Button variant="outline" className="h-auto py-3 flex-col gap-1" onClick={() => syncUsersMutation.mutate()} disabled={syncUsersMutation.isPending}>
                  {syncUsersMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Users className="h-5 w-5 text-blue-400" />}
                  <span className="text-xs">Pull Users</span>
                </Button>
                <Button variant="outline" className="h-auto py-3 flex-col gap-1" onClick={() => syncProductsMutation.mutate()} disabled={syncProductsMutation.isPending}>
                  {syncProductsMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Package className="h-5 w-5 text-blue-400" />}
                  <span className="text-xs">Pull Products</span>
                </Button>
                <Button variant="outline" className="h-auto py-3 flex-col gap-1" onClick={() => discoverRolesMutation.mutate()} disabled={discoverRolesMutation.isPending}>
                  {discoverRolesMutation.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Activity className="h-5 w-5 text-purple-400" />}
                  <span className="text-xs">Discover WP Roles</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ui-evolutions" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="h-5 w-5" />
                UI Evolutions Queue
              </CardTitle>
              <CardDescription>
                Automated UI/UX code refactors proposed by FORGE and SYNTHESIS
              </CardDescription>
            </CardHeader>
            <CardContent>
              {proposalsLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : uiProposals.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground bg-muted/20 border border-dashed rounded-lg">
                  <Palette className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No pending UI evolutionary proposals.</p>
                  <p className="text-sm mt-2 opacity-75">When FORGE or SYNTHESIS generate new designs, they will appear here for SENTINEL review.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {uiProposals.map((proposal) => (
                    <Card key={proposal.id} className="border-l-4 overflow-hidden" style={{ borderLeftColor: proposal.status === 'pending' ? 'var(--blue-500)' : proposal.status === 'approved' ? 'var(--green-500)' : 'var(--red-500)' }}>
                      <CardHeader className="bg-muted/30 pb-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <CardTitle className="text-base flex items-center gap-2">
                              {proposal.agentId} proposed a refactor for:
                              <Badge variant="outline" className="font-mono bg-background">{proposal.targetFile}</Badge>
                            </CardTitle>
                            <CardDescription className="mt-1">
                              {proposal.createdAt ? new Date(proposal.createdAt).toLocaleString() : "Unknown time"}
                            </CardDescription>
                          </div>
                          <Badge variant={proposal.status === 'pending' ? 'default' : proposal.status === 'approved' ? 'secondary' : 'destructive'} className="capitalize">
                            {proposal.status}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="pt-4 space-y-4">
                        <div>
                          <h4 className="font-medium text-sm mb-1">Description</h4>
                          <p className="text-sm text-foreground/80 whitespace-pre-wrap">{proposal.description || "No description provided."}</p>
                        </div>
                        
                        <div>
                          <h4 className="font-medium text-sm mb-1">Proposed Code / Diff</h4>
                          <ScrollArea className="h-[200px] w-full rounded-md border bg-muted/50 p-4">
                            <pre className="text-xs font-mono mb-4 whitespace-pre-wrap word-break-all">
                              {proposal.proposedDiff}
                            </pre>
                          </ScrollArea>
                        </div>

                        {proposal.status === 'pending' && (
                          <div className="flex gap-2 pt-2 border-t">
                            <Button
                              onClick={() => approveProposalMutation.mutate(proposal.id)}
                              disabled={approveProposalMutation.isPending || rejectProposalMutation.isPending}
                              className="bg-green-600 hover:bg-green-700"
                            >
                              <Check className="h-4 w-4 mr-2" />
                              Approve & Apply File
                            </Button>
                            <Button
                              variant="destructive"
                              onClick={() => rejectProposalMutation.mutate(proposal.id)}
                              disabled={approveProposalMutation.isPending || rejectProposalMutation.isPending}
                            >
                              <X className="h-4 w-4 mr-2" />
                              Reject
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Total Revenue</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">${(paymentSummary?.totalRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <p className="text-xs text-muted-foreground mt-1">{paymentSummary?.totalTransactions || 0} transactions</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Monthly Revenue</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-blue-600">${(paymentSummary?.monthlyRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <p className="text-xs text-muted-foreground mt-1">{paymentSummary?.monthlyTransactions || 0} this month</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Weekly Revenue</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-cyan-600">${(paymentSummary?.weeklyRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                <p className="text-xs text-muted-foreground mt-1">{paymentSummary?.weeklyTransactions || 0} this week</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Failed / Pending</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-amber-600">{(paymentSummary?.failedTransactions || 0) + (paymentSummary?.pendingTransactions || 0)}</div>
                <p className="text-xs text-muted-foreground mt-1">{paymentSummary?.failedTransactions || 0} failed, {paymentSummary?.pendingTransactions || 0} pending</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5" />
                Transaction Records
              </CardTitle>
              <CardDescription>All Stripe payment transactions</CardDescription>
            </CardHeader>
            <CardContent>
              {adminPaymentsLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="animate-pulse flex items-center gap-4 p-3">
                      <div className="h-10 w-10 rounded-full bg-muted"></div>
                      <div className="flex-1 space-y-2">
                        <div className="h-4 bg-muted rounded w-1/3"></div>
                        <div className="h-3 bg-muted rounded w-1/4"></div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (adminPayments?.payments || []).length > 0 ? (
                <div className="space-y-2">
                  {(adminPayments?.payments || []).map((payment) => (
                    <div key={payment.id} className="flex items-center justify-between p-3 rounded-md border" data-testid={`admin-payment-${payment.id}`}>
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-full ${payment.status === 'succeeded' ? 'bg-green-100' : payment.status === 'failed' ? 'bg-red-100' : 'bg-yellow-100'}`}>
                          <CreditCard className={`h-4 w-4 ${payment.status === 'succeeded' ? 'text-green-600' : payment.status === 'failed' ? 'text-red-600' : 'text-yellow-600'}`} />
                        </div>
                        <div>
                          <p className="font-medium text-sm">{payment.description || `Payment #${payment.id.slice(0, 8)}`}</p>
                          <p className="text-xs text-muted-foreground">
                            {payment.customerEmail || 'No email'} &middot; {payment.createdAt ? new Date(payment.createdAt).toLocaleString() : 'N/A'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant={payment.status === 'succeeded' ? 'default' : payment.status === 'failed' ? 'destructive' : 'secondary'}>
                          {payment.status || 'pending'}
                        </Badge>
                        <span className="font-semibold">${Number(payment.amount).toFixed(2)}</span>
                      </div>
                    </div>
                  ))}
                  {(adminPayments?.total || 0) > (adminPayments?.payments || []).length && (
                    <p className="text-center text-sm text-muted-foreground pt-2">
                      Showing {(adminPayments?.payments || []).length} of {adminPayments?.total} transactions
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <CreditCard className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No transactions recorded yet</p>
                  <p className="text-sm mt-1">Payments will appear here once members make purchases via Stripe.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="member-management" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Stethoscope className="w-5 h-5" />
                    Member Management
                  </CardTitle>
                  <CardDescription>Full access to member roster, enrollment, protocols, clinical analysis, and messaging</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <a href="/doctors" className="block">
                  <div className="p-4 rounded-xl border hover:bg-accent transition-colors cursor-pointer">
                    <Users className="w-8 h-8 mb-2 text-emerald-500" />
                    <h4 className="font-bold">Member Roster</h4>
                    <p className="text-sm text-muted-foreground mt-1">View and manage all members, add new members, assign doctors</p>
                  </div>
                </a>
                <a href="/blood-analysis" className="block">
                  <div className="p-4 rounded-xl border hover:bg-accent transition-colors cursor-pointer">
                    <Activity className="w-8 h-8 mb-2 text-violet-500" />
                    <h4 className="font-bold">Clinical Analysis</h4>
                    <p className="text-sm text-muted-foreground mt-1">Blood analysis, X-ray, skin analysis with AI</p>
                  </div>
                </a>
                <a href="/doctors" className="block">
                  <div className="p-4 rounded-xl border hover:bg-accent transition-colors cursor-pointer">
                    <FileText className="w-8 h-8 mb-2 text-blue-500" />
                    <h4 className="font-bold">Protocols & Messaging</h4>
                    <p className="text-sm text-muted-foreground mt-1">Protocol assignment, generation, and member communication</p>
                  </div>
                </a>
              </div>
              <div className="text-center pt-4">
                <Button asChild>
                  <a href="/admin/backoffice">
                    <Stethoscope className="w-4 h-4 mr-2" />
                    Open Full Member Tools in Backoffice
                  </a>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="woo-orders" className="space-y-4">
          <WooCommerceOrdersPanel />
        </TabsContent>

        <TabsContent value="system-health" className="space-y-6">
          <SystemHealthDashboard />
        </TabsContent>

        <TabsContent value="automation-health" className="space-y-6">
          <AutomationHealthPanel />
        </TabsContent>

        <TabsContent value="cross-division" className="space-y-6">
          <CrossDivisionHealthPanel />
          <ModelUpgradesPanel />
          <CrossDivisionHandoffsPanel />
          <SentinelAlertDedupePanel />
          <SentinelDataCategoryHealPanel />
          <SmokeTestPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ============================================================
// Cross-Division Handoffs Panel — MUSE → consumer pickup tracking
// ============================================================
interface HandoffSummaryRow {
  handoff: {
    id: string;
    sourceAgent: string;
    sourceDivision: string;
    sourceTaskId: string | null;
    driveUrl: string | null;
    consumerAgents: string[];
    slaMinutes: number;
    deadline: string;
    state: 'open' | 'picked_up' | 'derived' | 'completed' | 'overdue';
    notes: string | null;
    createdAt: string | null;
  };
  pickups: Array<{
    id: string;
    consumerAgent: string;
    status: 'started' | 'completed' | 'failed';
    derivedTaskId: string | null;
    derivedArtifactUrl: string | null;
    startedAt: string | null;
    completedAt: string | null;
  }>;
  consumerStatus: Record<string, 'pending' | 'started' | 'completed' | 'failed'>;
  isOverdue: boolean;
  pickupLatencyMinutes: number | null;
}

interface MuseHandoffAuditView {
  windowHours: number;
  totalHandoffs: number;
  open: number;
  pickedUp: number;
  derived: number;
  completed: number;
  overdue: number;
  avgPickupLatencyMinutes: number | null;
  dropOffByConsumer: Array<{ consumerAgent: string; expected: number; pickedUp: number; missed: number }>;
}

const STATE_BADGE: Record<HandoffSummaryRow['handoff']['state'], string> = {
  open: 'bg-amber-500/15 text-amber-700 border-amber-500/40',
  picked_up: 'bg-blue-500/15 text-blue-700 border-blue-500/40',
  derived: 'bg-cyan-500/15 text-cyan-700 border-cyan-500/40',
  completed: 'bg-green-500/15 text-green-700 border-green-500/40',
  overdue: 'bg-red-500/15 text-red-700 border-red-500/40',
};

const PICKUP_BADGE: Record<'pending' | 'started' | 'completed' | 'failed', string> = {
  pending: 'bg-gray-500/15 text-gray-600 border-gray-500/30',
  started: 'bg-blue-500/15 text-blue-700 border-blue-500/40',
  completed: 'bg-green-500/15 text-green-700 border-green-500/40',
  failed: 'bg-red-500/15 text-red-700 border-red-500/40',
};

const CONSUMER_OPTIONS = ['PRISM', 'PIXEL', 'PEXEL', 'JURIS', 'LEXICON', 'HELIX', 'DAEDALUS'];

function CrossDivisionHandoffsPanel() {
  const { toast } = useToast();
  const [stateFilter, setStateFilter] = useState<string>('');
  const [consumerFilter, setConsumerFilter] = useState<string>('');

  const handoffsQuery = useQuery<{ handoffs: HandoffSummaryRow[]; count: number }>({
    queryKey: ["/api/sentinel/handoffs", stateFilter, consumerFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (stateFilter) params.set('state', stateFilter);
      if (consumerFilter) params.set('consumer', consumerFilter);
      const qs = params.toString();
      return fetch(`/api/sentinel/handoffs${qs ? `?${qs}` : ''}`).then(r => {
        if (!r.ok) throw new Error('Failed to load handoffs');
        return r.json();
      });
    },
    refetchInterval: 60_000,
  });

  const auditQuery = useQuery<MuseHandoffAuditView>({
    queryKey: ["/api/sentinel/handoffs/audit"],
    queryFn: () =>
      fetch('/api/sentinel/handoffs/audit').then(r => {
        if (!r.ok) throw new Error('Failed to load audit snapshot');
        return r.json();
      }),
    refetchInterval: 60_000,
  });

  const sweepMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/sentinel/handoffs/sweep'),
    onSuccess: (data: any) => {
      toast({ title: 'SLA sweep complete', description: `Marked ${data?.markedOverdue ?? 0} overdue.` });
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/handoffs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/handoffs/audit"] });
    },
    onError: (err: any) =>
      toast({ title: 'Sweep failed', description: err?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  const audit = auditQuery.data;
  const handoffs = handoffsQuery.data?.handoffs ?? [];

  return (
    <div className="space-y-4" data-testid="panel-cross-division">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">Cross-Division Handoffs</h3>
          <p className="text-sm text-muted-foreground">
            MUSE outputs and which downstream consumers picked them up. Overdue handoffs are paged to SENTINEL and the Trustee.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="rounded border border-border bg-background px-2 py-1 text-sm"
            data-testid="select-handoff-state"
          >
            <option value="">All states</option>
            <option value="open">Open</option>
            <option value="picked_up">Picked Up</option>
            <option value="derived">Derived</option>
            <option value="completed">Completed</option>
            <option value="overdue">Overdue</option>
          </select>
          <select
            value={consumerFilter}
            onChange={(e) => setConsumerFilter(e.target.value)}
            className="rounded border border-border bg-background px-2 py-1 text-sm"
            data-testid="select-handoff-consumer"
          >
            <option value="">All consumers</option>
            {CONSUMER_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => sweepMutation.mutate()}
            disabled={sweepMutation.isPending}
            data-testid="button-sweep-handoffs"
          >
            {sweepMutation.isPending ? 'Sweeping…' : 'Run SLA Sweep'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Card><CardHeader className="pb-1"><CardDescription>Total (24h)</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold" data-testid="stat-total">{audit?.totalHandoffs ?? '…'}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Open</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-amber-600" data-testid="stat-open">{audit?.open ?? '…'}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Picked Up</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-blue-600" data-testid="stat-pickedup">{audit?.pickedUp ?? '…'}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Derived</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-cyan-600" data-testid="stat-derived">{audit?.derived ?? '…'}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Completed</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-green-600" data-testid="stat-completed">{audit?.completed ?? '…'}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Overdue</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-red-600" data-testid="stat-overdue">{audit?.overdue ?? '…'}</div></CardContent>
        </Card>
      </div>

      {audit && audit.dropOffByConsumer.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Consumer Drop-Off (24h)</CardTitle>
            <CardDescription>How often each consumer agent picked up vs missed a MUSE handoff.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
              {audit.dropOffByConsumer.map(d => (
                <div key={d.consumerAgent} className="flex items-center justify-between rounded border border-border px-3 py-2">
                  <span className="font-mono text-sm">{d.consumerAgent}</span>
                  <span className="text-sm">
                    <span className="text-green-600">{d.pickedUp}</span>
                    <span className="text-muted-foreground"> / {d.expected}</span>
                    {d.missed > 0 && <span className="ml-2 text-red-600">−{d.missed}</span>}
                  </span>
                </div>
              ))}
            </div>
            {audit.avgPickupLatencyMinutes !== null && (
              <p className="mt-3 text-sm text-muted-foreground">
                Avg pickup → completion latency: <strong>{Math.round(audit.avgPickupLatencyMinutes)}m</strong>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Handoffs</CardTitle>
          <CardDescription>Most recent {handoffs.length} handoffs. Auto-refreshes every 60s.</CardDescription>
        </CardHeader>
        <CardContent>
          {handoffsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!handoffsQuery.isLoading && handoffs.length === 0 && (
            <p className="text-sm text-muted-foreground" data-testid="empty-handoffs">
              No handoffs match the current filter. MUSE outputs will appear here as soon as they complete.
            </p>
          )}
          <div className="space-y-3">
            {handoffs.map(row => (
              <div key={row.handoff.id} className="rounded border border-border p-3" data-testid={`handoff-${row.handoff.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold">{row.handoff.sourceAgent}</span>
                      <Badge className={STATE_BADGE[row.handoff.state]} data-testid={`state-${row.handoff.id}`}>
                        {row.handoff.state}
                      </Badge>
                      {row.isOverdue && row.handoff.state !== 'overdue' && (
                        <Badge className={STATE_BADGE.overdue}>past SLA</Badge>
                      )}
                    </div>
                    <div className="mt-1 truncate text-sm text-muted-foreground" title={row.handoff.notes ?? undefined}>
                      {row.handoff.notes ?? '(no notes)'}
                    </div>
                    {row.handoff.driveUrl && (
                      <a
                        href={row.handoff.driveUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-blue-500 hover:underline"
                      >
                        Open output ↗
                      </a>
                    )}
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <div>SLA {row.handoff.slaMinutes}m</div>
                    <div>Deadline {new Date(row.handoff.deadline).toLocaleString()}</div>
                  </div>
                </div>
                <Separator className="my-2" />
                <div className="flex flex-wrap gap-1.5">
                  {row.handoff.consumerAgents.map(consumer => {
                    const status = row.consumerStatus[consumer] ?? 'pending';
                    return (
                      <Badge key={consumer} className={PICKUP_BADGE[status]} data-testid={`pickup-${row.handoff.id}-${consumer}`}>
                        {consumer}: {status}
                      </Badge>
                    );
                  })}
                </div>
                {row.pickups.some(p => p.derivedArtifactUrl || p.derivedTaskId) && (
                  <div className="mt-2 space-y-1 text-xs">
                    <div className="font-semibold text-muted-foreground">Derived artifacts:</div>
                    {row.pickups
                      .filter(p => p.derivedArtifactUrl || p.derivedTaskId)
                      .map(p => (
                        <div key={p.id} className="flex items-center gap-2" data-testid={`derived-${row.handoff.id}-${p.consumerAgent}`}>
                          <span className="font-mono">{p.consumerAgent}</span>
                          {p.derivedArtifactUrl ? (
                            <a
                              href={p.derivedArtifactUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-500 hover:underline"
                            >
                              {p.derivedArtifactUrl} ↗
                            </a>
                          ) : (
                            <span className="text-muted-foreground">task {p.derivedTaskId?.slice(0, 8)}…</span>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================
// SENTINEL Data-Category Self-Heal Panel — one-click provision of
// missing data categories (POST /api/sentinel/data-categories/heal)
// ============================================================
interface DataCategoryHealResult {
  success: boolean;
  missingBefore: number;
  provisioned: { name: string; createTypeSql: string }[];
  stillMissing: { name: string; createTypeSql: string; error: string }[];
  message?: string;
}

function SentinelDataCategoryHealPanel() {
  const { toast } = useToast();
  const [result, setResult] = useState<DataCategoryHealResult | null>(null);

  const healMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/sentinel/data-categories/heal');
      return (await res.json()) as DataCategoryHealResult;
    },
    onSuccess: (data) => {
      setResult(data);
      if (data.missingBefore === 0) {
        toast({
          title: 'Nothing to heal',
          description: data.message ?? 'No missing data categories detected.',
        });
      } else if (data.stillMissing.length === 0) {
        toast({
          title: 'Data categories healed',
          description: `Provisioned ${data.provisioned.length} missing data ${data.provisioned.length === 1 ? 'category' : 'categories'}.`,
        });
      } else {
        toast({
          title: 'Partially healed',
          description: `Provisioned ${data.provisioned.length}; ${data.stillMissing.length} still need a reviewed migration.`,
          variant: 'destructive',
        });
      }
    },
    onError: (e: any) =>
      toast({ title: 'Heal failed', description: e?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  return (
    <div className="space-y-4" data-testid="panel-data-category-heal">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-medium">Data Categories</h3>
          <p className="text-sm text-muted-foreground">
            Spotted a "Database missing data category" alert? Run the same guarded self-heal the boot path uses to
            provision any safely-creatable categories immediately. Categories that need a reviewed migration are
            reported back below.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => healMutation.mutate()}
          disabled={healMutation.isPending}
          data-testid="button-heal-data-categories"
        >
          {healMutation.isPending ? 'Healing…' : 'Heal missing data categories'}
        </Button>
      </div>

      {result && (
        <Card data-testid="data-category-heal-result">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Last heal result</CardTitle>
            <CardDescription>
              {result.missingBefore === 0
                ? (result.message ?? 'No missing data categories detected — nothing to heal.')
                : `${result.missingBefore} missing before · ${result.provisioned.length} provisioned · ${result.stillMissing.length} still missing`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.provisioned.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge className="bg-green-500/15 text-green-700 border-green-500/40">
                    {result.provisioned.length} provisioned
                  </Badge>
                </div>
                {result.provisioned.map((p) => (
                  <div
                    key={p.name}
                    className="rounded border border-border p-2"
                    data-testid={`provisioned-${p.name}`}
                  >
                    <div className="font-mono text-sm font-semibold break-all">{p.name}</div>
                    <div className="mt-1 font-mono text-xs text-muted-foreground break-all">{p.createTypeSql}</div>
                  </div>
                ))}
              </div>
            )}

            {result.stillMissing.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge className="bg-red-500/15 text-red-700 border-red-500/40">
                    {result.stillMissing.length} still missing
                  </Badge>
                </div>
                {result.stillMissing.map((s) => (
                  <div
                    key={s.name}
                    className="rounded border border-red-500/40 p-2"
                    data-testid={`still-missing-${s.name}`}
                  >
                    <div className="font-mono text-sm font-semibold break-all">{s.name}</div>
                    <div className="mt-1 font-mono text-xs text-muted-foreground break-all">{s.createTypeSql}</div>
                    <div className="mt-1 text-xs text-red-600 break-all" data-testid={`still-missing-error-${s.name}`}>
                      {s.error}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {result.missingBefore > 0 && result.provisioned.length === 0 && result.stillMissing.length === 0 && (
              <p className="text-sm text-muted-foreground">No changes were applied.</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ============================================================
// SENTINEL Alert Dedupe Panel — surfaces suppressed alerts
// ============================================================
interface AlertDedupeRow {
  alert_key: string;
  alert_type: string;
  entity: string;
  severity: string;
  bucket: string | null;
  last_sent_at: string;
  cooldown_seconds: number;
  fired_count: number;
  suppressed_count: number;
  resolved_at: string | null;
}

function SentinelAlertDedupePanel() {
  const { toast } = useToast();
  const dedupeQuery = useQuery<{ rows: AlertDedupeRow[]; count: number }>({
    queryKey: ["/api/sentinel/alert-dedupe"],
    queryFn: () =>
      fetch('/api/sentinel/alert-dedupe?limit=200').then(r => {
        if (!r.ok) throw new Error('Failed to load alert dedupe');
        return r.json();
      }),
    refetchInterval: 60_000,
  });

  const resolveMutation = useMutation({
    mutationFn: (row: AlertDedupeRow) =>
      apiRequest('POST', '/api/sentinel/alert-dedupe/resolve', {
        alertType: row.alert_type,
        entity: row.entity,
        severity: row.severity,
        bucket: row.bucket ?? undefined,
      }),
    onSuccess: () => {
      toast({ title: 'Alert resolved', description: 'Next recurrence will be delivered.' });
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/alert-dedupe"] });
    },
    onError: (e: any) => toast({ title: 'Resolve failed', description: e?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  const clearMutation = useMutation({
    mutationFn: (alertKey: string) =>
      apiRequest('DELETE', `/api/sentinel/alert-dedupe/${encodeURIComponent(alertKey)}`),
    onSuccess: () => {
      toast({ title: 'Dedupe row cleared' });
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/alert-dedupe"] });
    },
    onError: (e: any) => toast({ title: 'Clear failed', description: e?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  const drainMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/sentinel/alert-dedupe/drain-backfill');
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: 'Backfill drained', description: `Collapsed ${data?.collapsed ?? 0} stale dedupe rows.` });
      queryClient.invalidateQueries({ queryKey: ["/api/sentinel/alert-dedupe"] });
    },
    onError: (e: any) => toast({ title: 'Drain failed', description: e?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  const rows = dedupeQuery.data?.rows ?? [];
  const suppressedTotal = rows.reduce((sum, r) => sum + Number(r.suppressed_count ?? 0), 0);
  const activeSuppressed = rows.filter(r => !r.resolved_at && Number(r.suppressed_count ?? 0) > 0);

  return (
    <div className="space-y-4" data-testid="panel-alert-dedupe">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-medium">SENTINEL Alert Dedupe</h3>
          <p className="text-sm text-muted-foreground">
            Alerts suppressed by the dedupe cooldown. Resolve a row so the next recurrence emails operators again,
            clear it to fully forget the key, or drain stale backfill duplicates.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => drainMutation.mutate()}
          disabled={drainMutation.isPending}
          data-testid="button-drain-backfill"
        >
          {drainMutation.isPending ? 'Draining…' : 'Drain backfill duplicates'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardHeader className="pb-1"><CardDescription>Tracked keys</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold" data-testid="stat-dedupe-keys">{rows.length}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Suppressed (total)</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-amber-600" data-testid="stat-dedupe-suppressed">{suppressedTotal}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Active w/ suppressions</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-red-600" data-testid="stat-dedupe-active">{activeSuppressed.length}</div></CardContent>
        </Card>
        <Card><CardHeader className="pb-1"><CardDescription>Resolved</CardDescription></CardHeader>
          <CardContent><div className="text-2xl font-bold text-green-600" data-testid="stat-dedupe-resolved">{rows.filter(r => r.resolved_at).length}</div></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent alert keys</CardTitle>
          <CardDescription>Auto-refreshes every 60s. A high suppressed count usually means an agent is stuck in a loop.</CardDescription>
        </CardHeader>
        <CardContent>
          {dedupeQuery.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {dedupeQuery.isError && (
            <p className="text-sm text-red-600" data-testid="error-alert-dedupe">
              Failed to load alert dedupe: {(dedupeQuery.error as any)?.message ?? 'Unknown error'}
            </p>
          )}
          {!dedupeQuery.isLoading && !dedupeQuery.isError && rows.length === 0 && (
            <p className="text-sm text-muted-foreground" data-testid="empty-alert-dedupe">
              No alert dedupe rows yet. Suppressed alerts will appear here once SENTINEL fires.
            </p>
          )}
          <div className="space-y-2">
            {rows.map(row => {
              const suppressed = Number(row.suppressed_count ?? 0);
              const resolved = !!row.resolved_at;
              return (
                <div
                  key={row.alert_key}
                  className="flex flex-wrap items-start justify-between gap-3 rounded border border-border p-3"
                  data-testid={`alert-dedupe-${row.alert_key}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold break-all">{row.alert_key}</span>
                      <Badge className={
                        row.severity === 'urgent' ? 'bg-red-500/15 text-red-700 border-red-500/40'
                          : row.severity === 'high' ? 'bg-amber-500/15 text-amber-700 border-amber-500/40'
                          : 'bg-gray-500/15 text-gray-700 border-gray-500/30'
                      }>
                        {row.severity}
                      </Badge>
                      {resolved && <Badge className="bg-green-500/15 text-green-700 border-green-500/40">resolved</Badge>}
                      {!resolved && suppressed > 0 && (
                        <Badge className="bg-amber-500/15 text-amber-700 border-amber-500/40" data-testid={`suppressed-badge-${row.alert_key}`}>
                          {suppressed} suppressed
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      type <span className="font-mono">{row.alert_type}</span> · entity <span className="font-mono">{row.entity}</span>
                      {row.bucket && <> · bucket <span className="font-mono">{row.bucket}</span></>}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Fired {row.fired_count}× · last sent {new Date(row.last_sent_at).toLocaleString()} · cooldown {row.cooldown_seconds}s
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={resolved || resolveMutation.isPending}
                      onClick={() => resolveMutation.mutate(row)}
                      data-testid={`button-resolve-${row.alert_key}`}
                    >
                      Resolve
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={clearMutation.isPending}
                      onClick={() => clearMutation.mutate(row.alert_key)}
                      data-testid={`button-clear-${row.alert_key}`}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================
// Cross-Division Health Panel — per-division 7-day in/out grid
// Refreshed every 6h server-side; this UI re-fetches on mount + every 5m.
// Private-domain PMA tooling — internal coordination only.
// ============================================================
interface CrossDivisionHealthRow {
  division: string;
  inboundHandoffs: number;
  outboundHandoffs: number;
  completedTasks: number;
  integrityViolations: number;
  avgPickupLatencyMinutes: number | null;
  isolationScore: number;
  flagged: boolean;
  flagReason?: string;
}
interface CrossDivisionHealthSnapshotView {
  windowDays: number;
  generatedAt: string;
  divisions: CrossDivisionHealthRow[];
}

function CrossDivisionHealthPanel() {
  const { toast } = useToast();
  const [drilldown, setDrilldown] = useState<string | null>(null);
  const healthQuery = useQuery<{ snapshot: CrossDivisionHealthSnapshotView }>({
    queryKey: ['/api/admin/cross-division-health'],
    queryFn: () => fetch('/api/admin/cross-division-health').then(r => {
      if (!r.ok) throw new Error('Failed to load cross-division health');
      return r.json();
    }),
    refetchInterval: 5 * 60_000,
  });
  const handoffsQuery = useQuery<{ handoffs: any[] }>({
    queryKey: ['/api/sentinel/handoffs', 'drilldown', drilldown],
    queryFn: () => fetch(`/api/sentinel/handoffs?limit=25&division=${encodeURIComponent(drilldown ?? '')}`).then(r => r.ok ? r.json() : { handoffs: [] }),
    enabled: !!drilldown,
  });
  const refreshMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/admin/cross-division-health/refresh'),
    onSuccess: () => {
      toast({ title: 'Snapshot refreshed' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/cross-division-health'] });
    },
    onError: (e: any) => toast({ title: 'Refresh failed', description: e?.message ?? 'Unknown error', variant: 'destructive' }),
  });

  const snap = healthQuery.data?.snapshot;
  const flaggedCount = snap?.divisions.filter(d => d.flagged).length ?? 0;

  return (
    <div className="space-y-3" data-testid="panel-cross-division-health">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">Cross-Division Health (7-day window)</h3>
          <p className="text-sm text-muted-foreground">
            Per-division inbound/outbound handoffs and isolation score across the 7 PMA divisions. Refreshed automatically every 6 hours.
            {snap && ` Last snapshot: ${new Date(snap.generatedAt).toLocaleString()}.`}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refreshMutation.mutate()}
          disabled={refreshMutation.isPending}
          data-testid="button-refresh-cross-division-health"
        >
          {refreshMutation.isPending ? 'Refreshing…' : 'Refresh now'}
        </Button>
      </div>

      {flaggedCount > 0 && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700" data-testid="alert-flagged-divisions">
          {flaggedCount} division{flaggedCount === 1 ? ' has' : 's have'} a red-flag isolation finding. Review the rows below.
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {healthQuery.isLoading && <p className="text-sm text-muted-foreground">Loading division metrics…</p>}
        {snap?.divisions.map(d => (
          <Card key={d.division} className={d.flagged ? 'border-red-500/40' : ''} data-testid={`division-card-${d.division}`}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base capitalize">{d.division}</CardTitle>
                {d.flagged && <Badge className="bg-red-500/15 text-red-700 border-red-500/40">flagged</Badge>}
              </div>
              <CardDescription>Isolation score: <strong>{d.isolationScore}</strong>/100</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span>Inbound handoffs</span><span data-testid={`inbound-${d.division}`} className="font-mono">{d.inboundHandoffs}</span></div>
              <div className="flex justify-between"><span>Outbound handoffs</span><span data-testid={`outbound-${d.division}`} className="font-mono">{d.outboundHandoffs}</span></div>
              <div className="flex justify-between"><span>Completed tasks</span><span className="font-mono">{d.completedTasks}</span></div>
              <div className="flex justify-between">
                <span>Integrity violations</span>
                <span data-testid={`violations-${d.division}`} className={`font-mono ${d.integrityViolations >= 5 ? 'text-red-700 font-bold' : ''}`}>{d.integrityViolations}</span>
              </div>
              <div className="flex justify-between"><span>Avg pickup latency</span><span className="font-mono">{d.avgPickupLatencyMinutes !== null ? `${d.avgPickupLatencyMinutes}m` : '—'}</span></div>
              {d.flagged && d.flagReason && (
                <p className="mt-2 rounded border border-red-500/30 bg-red-500/5 p-2 text-xs text-red-700">{d.flagReason}</p>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 h-7 px-2 text-xs"
                onClick={() => setDrilldown(d.division)}
                data-testid={`button-drilldown-${d.division}`}
              >
                Drill into recent handoffs →
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {drilldown && (
        <Card className="mt-3" data-testid={`drilldown-panel-${drilldown}`}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base capitalize">Recent handoffs · {drilldown}</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => setDrilldown(null)}>Close</Button>
            </div>
            <CardDescription>Last 25 cross-division handoffs (filtered to {drilldown} as source or consumer division).</CardDescription>
          </CardHeader>
          <CardContent>
            {handoffsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading handoffs…</p>}
            {!handoffsQuery.isLoading && (() => {
              const rows: Array<{
                handoff: { id: string; sourceAgent: string; sourceDivision: string; state: string; createdAt: string; consumerAgents: string[] };
                pickups: Array<{ consumerAgent: string; status: string }>;
                pickupLatencyMinutes: number | null;
                isOverdue: boolean;
              }> = handoffsQuery.data?.handoffs ?? [];
              if (rows.length === 0) return <p className="text-sm text-muted-foreground">No handoffs found for this division in the recent window.</p>;
              return (
                <div className="space-y-2 text-sm">
                  {rows.map((row) => {
                    const h = row.handoff;
                    const consumerLabel = row.pickups.length > 0
                      ? row.pickups.map(p => `${p.consumerAgent}:${p.status}`).join(', ')
                      : (h.consumerAgents ?? []).join(', ') || '—';
                    return (
                      <div key={h.id} className="flex items-center justify-between rounded border px-2 py-1">
                        <div className="font-mono text-xs">{h.sourceAgent} ({h.sourceDivision}) → {consumerLabel}</div>
                        <div className="text-xs text-muted-foreground">
                          {h.state} · {row.isOverdue ? 'overdue · ' : ''}
                          {row.pickupLatencyMinutes !== null ? `${row.pickupLatencyMinutes}m · ` : ''}
                          {h.createdAt ? new Date(h.createdAt).toLocaleString() : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ============================================================
// Model Upgrades Panel — ARCHITECT proposes nightly, Trustee one-click Apply
// ============================================================
interface ModelUpgradeProposal {
  id: string;
  agentId: string;
  currentProvider: string;
  currentModel: string;
  proposedProvider: string;
  proposedModel: string;
  category: string;
  rationale: string;
  scoreCurrent: number | null;
  scoreProposed: number | null;
  status: 'proposed' | 'applied' | 'rejected' | 'superseded';
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string | null;
}

function ModelUpgradesPanel() {
  const { toast } = useToast();
  const proposalsQuery = useQuery<{ proposals: ModelUpgradeProposal[] }>({
    queryKey: ['/api/admin/model-upgrades/proposals'],
    queryFn: () => fetch('/api/admin/model-upgrades/proposals?status=proposed').then(r => {
      if (!r.ok) throw new Error('Failed to load proposals');
      return r.json();
    }),
    refetchInterval: 60_000,
  });
  const runNowMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/admin/model-upgrades/run-now'),
    onSuccess: (data: any) => {
      toast({ title: 'Evaluator run', description: `${data?.created ?? 0} new proposals` });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/model-upgrades/proposals'] });
    },
    onError: (e: any) => toast({ title: 'Evaluator failed', description: e?.message, variant: 'destructive' }),
  });
  const applyMutation = useMutation({
    mutationFn: (id: string) => apiRequest('POST', `/api/admin/model-upgrades/proposals/${id}/apply`),
    onSuccess: () => {
      toast({ title: 'Upgrade applied' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/model-upgrades/proposals'] });
    },
    onError: (e: any) => toast({ title: 'Apply failed', description: e?.message, variant: 'destructive' }),
  });
  const rejectMutation = useMutation({
    mutationFn: (id: string) => apiRequest('POST', `/api/admin/model-upgrades/proposals/${id}/reject`),
    onSuccess: () => {
      toast({ title: 'Proposal rejected' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/model-upgrades/proposals'] });
    },
    onError: (e: any) => toast({ title: 'Reject failed', description: e?.message, variant: 'destructive' }),
  });

  const proposals = proposalsQuery.data?.proposals ?? [];

  return (
    <div className="space-y-3" data-testid="panel-model-upgrades">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">Proposed Agent Model Upgrades</h3>
          <p className="text-sm text-muted-foreground">
            ARCHITECT evaluates Anthropic, Google, OpenAI, OpenRouter, HuggingFace, and Abacus nightly and writes proposals here.
            Nothing is auto-applied — Trustee approval required for every swap.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => runNowMutation.mutate()}
          disabled={runNowMutation.isPending}
          data-testid="button-run-evaluator"
        >
          {runNowMutation.isPending ? 'Evaluating…' : 'Run evaluator now'}
        </Button>
      </div>

      {proposalsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading proposals…</p>}
      {!proposalsQuery.isLoading && proposals.length === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="empty-proposals">
          No pending model upgrade proposals. ARCHITECT will repost once a candidate beats the incumbent by 8+ points.
        </p>
      )}

      <div className="space-y-2">
        {proposals.map(p => (
          <Card key={p.id} data-testid={`proposal-${p.id}`}>
            <CardContent className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{p.agentId}</span>
                    <Badge variant="outline" className="text-xs">{p.category}</Badge>
                  </div>
                  <div className="mt-1 text-sm">
                    <span className="text-muted-foreground line-through">{p.currentProvider}/{p.currentModel}</span>
                    <span className="mx-2">→</span>
                    <span className="font-semibold">{p.proposedProvider}/{p.proposedModel}</span>
                  </div>
                  {(p.scoreCurrent !== null || p.scoreProposed !== null) && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Score: {p.scoreCurrent ?? '—'} → <span className="text-green-600">{p.scoreProposed ?? '—'}</span>
                    </div>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">{p.rationale}</p>
                </div>
                <div className="flex flex-col gap-2">
                  <Button
                    size="sm"
                    onClick={() => applyMutation.mutate(p.id)}
                    disabled={applyMutation.isPending}
                    data-testid={`button-apply-${p.id}`}
                  >
                    Apply
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => rejectMutation.mutate(p.id)}
                    disabled={rejectMutation.isPending}
                    data-testid={`button-reject-${p.id}`}
                  >
                    Reject
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

interface WooOrder {
  id: number;
  orderNumber: string;
  status: string;
  statusCategory: 'actionable' | 'non-actionable';
  qualifiesForFulfillment: boolean;
  statusReason: string;
  total: string;
  currency: string;
  customerName: string;
  customerEmail: string;
  dateCreated: string;
  lineItemsCount: number;
  paymentMethod: string;
}

const STATUS_COLORS: Record<string, { bg: string; text: string; border: string; label: string }> = {
  completed: { bg: 'bg-green-500/10', text: 'text-green-700', border: 'border-green-500/30', label: 'Completed' },
  processing: { bg: 'bg-blue-500/10', text: 'text-blue-700', border: 'border-blue-500/30', label: 'Processing' },
  pending: { bg: 'bg-amber-500/10', text: 'text-amber-700', border: 'border-amber-500/30', label: 'Pending' },
  'on-hold': { bg: 'bg-orange-500/10', text: 'text-orange-700', border: 'border-orange-500/30', label: 'On Hold' },
  cancelled: { bg: 'bg-gray-500/10', text: 'text-gray-700', border: 'border-gray-500/30', label: 'Cancelled' },
  refunded: { bg: 'bg-purple-500/10', text: 'text-purple-700', border: 'border-purple-500/30', label: 'Refunded' },
  failed: { bg: 'bg-red-500/10', text: 'text-red-700', border: 'border-red-500/30', label: 'Failed' },
};

function getStatusStyle(status: string) {
  return STATUS_COLORS[status.toLowerCase()] ?? { bg: 'bg-gray-500/10', text: 'text-gray-700', border: 'border-gray-500/30', label: status };
}

function WooCommerceOrdersPanel() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  const queryStatus = statusFilter === "all" ? undefined : statusFilter;

  const { data: ordersData, isLoading, refetch, isFetching } = useQuery<{
    orders: WooOrder[];
    total: number;
    totalPages: number;
  }>({
    queryKey: ["/api/woocommerce/orders", statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), per_page: "20" });
      if (queryStatus) params.set("status", queryStatus);
      return fetch(`/api/woocommerce/orders?${params}`).then(r => r.json());
    },
    staleTime: 30000,
  });

  const { data: orderStats } = useQuery<{
    totalOrders: number;
    pendingOrders: number;
    processingOrders: number;
    completedOrders: number;
    recentRevenue: number;
  }>({
    queryKey: ["/api/woocommerce/order-stats"],
    staleTime: 60000,
  });

  const orders = ordersData?.orders ?? [];
  const total = ordersData?.total ?? 0;
  const totalPages = ordersData?.totalPages ?? 1;

  const actionableCount = orders.filter(o => o.qualifiesForFulfillment).length;
  const nonActionableCount = orders.filter(o => !o.qualifiesForFulfillment).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-amber-500" />
            WooCommerce Orders
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Orders are verified for fulfillment eligibility. Only "completed" or "processing" orders qualify.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Total (30d)</p>
            <p className="text-2xl font-bold">{orderStats?.totalOrders ?? "—"}</p>
          </CardContent>
        </Card>
        <Card className="border-green-500/20 bg-green-500/5">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Completed</p>
            <p className="text-2xl font-bold text-green-600">{orderStats?.completedOrders ?? "—"}</p>
          </CardContent>
        </Card>
        <Card className="border-blue-500/20 bg-blue-500/5">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Processing</p>
            <p className="text-2xl font-bold text-blue-600">{orderStats?.processingOrders ?? "—"}</p>
          </CardContent>
        </Card>
        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Pending</p>
            <p className="text-2xl font-bold text-amber-600">{orderStats?.pendingOrders ?? "—"}</p>
          </CardContent>
        </Card>
      </div>

      {orders.length > 0 && (
        <div className="flex gap-3 text-sm">
          <span className="flex items-center gap-1.5 text-green-600">
            <CheckCircle2 className="w-4 h-4" />
            {actionableCount} actionable
          </span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <XCircle className="w-4 h-4 text-red-500" />
            {nonActionableCount} non-actionable
          </span>
        </div>
      )}

      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">Filter by status:</span>
        <div className="flex flex-wrap gap-2">
          {["all", "completed", "processing", "pending", "on-hold", "cancelled", "refunded", "failed"].map((s) => (
            <button
              key={s}
              onClick={() => { setStatusFilter(s); setPage(1); }}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                statusFilter === s
                  ? s === "all"
                    ? "bg-foreground text-background border-foreground"
                    : `${getStatusStyle(s).bg} ${getStatusStyle(s).text} ${getStatusStyle(s).border}`
                  : "bg-transparent border-border text-muted-foreground hover:border-foreground/30"
              }`}
            >
              {s === "all" ? "All" : getStatusStyle(s).label}
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
            </div>
          ) : orders.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <ShoppingCart className="w-12 h-12 mx-auto mb-4 opacity-30" />
              <p className="font-medium">No orders found</p>
              <p className="text-sm mt-1">
                {statusFilter !== "all"
                  ? `No orders with status "${statusFilter}".`
                  : "No WooCommerce orders available. Make sure WooCommerce is connected."}
              </p>
            </div>
          ) : (
            <div className="divide-y">
              {orders.map((order) => {
                const style = getStatusStyle(order.status);
                return (
                  <div
                    key={order.id}
                    className={`flex items-center justify-between gap-4 p-4 hover:bg-muted/30 transition-colors ${
                      order.qualifiesForFulfillment ? "" : "opacity-75"
                    }`}
                    data-testid={`woo-order-${order.id}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`p-2 rounded-full flex-shrink-0 ${order.qualifiesForFulfillment ? "bg-green-500/10" : "bg-red-500/10"}`}>
                        {order.qualifiesForFulfillment
                          ? <CheckCircle2 className="w-4 h-4 text-green-600" />
                          : <XCircle className="w-4 h-4 text-red-500" />
                        }
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm">#{order.orderNumber || order.id}</p>
                          <Badge className={`text-xs capitalize ${style.bg} ${style.text} border ${style.border}`}>
                            {style.label}
                          </Badge>
                          {order.qualifiesForFulfillment ? (
                            <Badge variant="outline" className="text-xs bg-green-500/10 text-green-700 border-green-500/30">
                              Actionable
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs bg-red-500/10 text-red-700 border-red-500/30">
                              Non-Actionable
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {order.customerName || "Guest"} &middot; {order.customerEmail || "No email"} &middot; {order.lineItemsCount} item(s)
                        </p>
                        {!order.qualifiesForFulfillment && (
                          <p className="text-xs text-red-500 mt-0.5">{order.statusReason}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="font-semibold text-sm">
                        {order.currency || "$"}{parseFloat(order.total || "0").toFixed(2)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {order.dateCreated ? new Date(order.dateCreated).toLocaleDateString() : "—"}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Showing page {page} of {totalPages} ({total} total)
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}>
              Previous
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Smoke Test Panel — Task #244
// On-demand smoke harness: top pages + every authenticated /api/* + Diane regression.
// ============================================================
type SmokePersonaId = 'member' | 'doctor' | 'admin' | 'trustee';
interface SmokeCheckRow {
  category: 'page' | 'api' | 'diane' | 'browser';
  name: string;
  method?: string;
  target: string;
  status: 'pass' | 'fail' | 'skip';
  httpCode?: number;
  durationMs: number;
  message?: string;
  persona?: SmokePersonaId;
}
interface SmokePersonaTotals {
  total: number; passed: number; failed: number; skipped: number;
}
interface SmokeReport {
  ranAt: string;
  trigger: string;
  apiBase: string;
  webBase: string;
  durationMs: number;
  totals: { total: number; passed: number; failed: number; skipped: number };
  personaTotals?: Partial<Record<SmokePersonaId, SmokePersonaTotals>>;
  checks: SmokeCheckRow[];
  ok: boolean;
}

function SmokeTestPanel() {
  const { toast } = useToast();
  const [report, setReport] = useState<SmokeReport | null>(null);
  const [loading, setLoading] = useState(false);

  const loadLast = async () => {
    try {
      const res = await apiRequest('GET', '/api/admin/smoke-tests/last');
      const data = await res.json();
      if (data?.report) setReport(data.report);
    } catch {
      // silent — fresh dashboards have no last run
    }
  };

  const run = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('POST', '/api/admin/smoke-tests/run', {});
      const data: SmokeReport = await res.json();
      setReport(data);
      toast({
        title: data.ok ? 'Smoke tests GREEN' : 'Smoke tests RED',
        description: `${data.totals.passed}/${data.totals.total} passed in ${data.durationMs}ms`,
        variant: data.ok ? 'default' : 'destructive',
      });
    } catch (err: any) {
      toast({ title: 'Smoke run failed', description: err?.message ?? String(err), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card data-testid="panel-smoke-tests">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Smoke Tests</CardTitle>
            <CardDescription>
              Logs in as a test member, hits every top page + authenticated API, and runs a Diane round-trip. Catches the silent-401 bug class.
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={loadLast} data-testid="button-smoke-last">
              Load Last
            </Button>
            <Button size="sm" onClick={run} disabled={loading} data-testid="button-smoke-run">
              {loading ? 'Running…' : 'Run Now'}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!report && (
          <p className="text-sm text-muted-foreground">No run yet. Click <strong>Run Now</strong> to execute the harness.</p>
        )}
        {report && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant={report.ok ? 'default' : 'destructive'}>
                {report.ok ? 'GREEN' : 'RED'}
              </Badge>
              <span className="text-sm">
                <strong>{report.totals.passed}</strong> pass &middot;{' '}
                <strong className={report.totals.failed > 0 ? 'text-red-500' : ''}>{report.totals.failed}</strong> fail &middot;{' '}
                <strong>{report.totals.skipped}</strong> skip &middot; {report.durationMs}ms
              </span>
              <span className="text-xs text-muted-foreground">
                {report.trigger} &middot; {new Date(report.ranAt).toLocaleString()}
              </span>
            </div>
            {report.personaTotals && Object.keys(report.personaTotals).length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs" data-testid="smoke-persona-totals">
                {(Object.entries(report.personaTotals) as [SmokePersonaId, SmokePersonaTotals | undefined][])
                  .filter((entry): entry is [SmokePersonaId, SmokePersonaTotals] => !!entry[1])
                  .sort((a, b) => a[0].localeCompare(b[0]))
                  .map(([persona, t]) => (
                    <Badge
                      key={persona}
                      variant={t.failed > 0 ? 'destructive' : 'secondary'}
                      data-testid={`smoke-persona-${persona}`}
                    >
                      {persona}: {t.passed}/{t.total} pass &middot; {t.failed} fail &middot; {t.skipped} skip
                    </Badge>
                  ))}
              </div>
            )}
            <ScrollArea className="h-[320px] rounded border">
              <div className="divide-y text-sm font-mono">
                {report.checks.map((c, i) => (
                  <div
                    key={i}
                    className={`flex items-center gap-2 px-3 py-1.5 ${
                      c.status === 'fail' ? 'bg-red-500/10' : c.status === 'skip' ? 'bg-amber-500/10' : ''
                    }`}
                    data-testid={`row-smoke-${c.status}`}
                  >
                    <span className="w-6 text-center">
                      {c.status === 'pass' ? '✓' : c.status === 'fail' ? '✗' : '·'}
                    </span>
                    <span className="w-12 text-xs text-muted-foreground">{c.httpCode ?? '—'}</span>
                    <span className="w-16 text-xs uppercase text-muted-foreground">{c.method ?? 'GET'}</span>
                    <span className="w-16 text-xs uppercase text-muted-foreground">{c.persona ?? '—'}</span>
                    <span className="flex-1 truncate">{c.target}</span>
                    {c.message && <span className="text-xs text-red-500 truncate">{c.message}</span>}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </>
        )}
      </CardContent>
    </Card>
  );
}
