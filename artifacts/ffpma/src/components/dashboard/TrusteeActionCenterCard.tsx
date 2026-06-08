import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ShieldAlert, AlertTriangle, Activity, RefreshCw, Send, Loader2 } from "lucide-react";

interface ChannelDelivery {
  attempted: boolean;
  ok: boolean;
}

interface ChannelsSummary {
  telegram: ChannelDelivery;
  whatsapp: ChannelDelivery & { rowId?: string | null; isFallback?: boolean };
  label: "telegram" | "whatsapp_fallback" | "both_urgent" | "none";
}

interface ActionItem {
  key: string;
  alertType: string;
  entity: string | null;
  severity: "low" | "normal" | "high" | "urgent";
  fromAgent: string | null;
  title: string;
  message: string;
  firstSeen: string;
  lastSeen: string;
  recipients: number;
  unread: number;
  sampleId: string;
  channels: ChannelsSummary | null;
  whatsappRowId: string | null;
}

const CHANNEL_BADGE: Record<
  ChannelsSummary["label"],
  { label: string; className: string; testid: string }
> = {
  telegram: {
    label: "telegram",
    className: "border-sky-500/40 text-sky-200 bg-sky-500/10 text-[10px]",
    testid: "telegram",
  },
  whatsapp_fallback: {
    label: "whatsapp (fallback)",
    className: "border-amber-500/50 text-amber-200 bg-amber-500/10 text-[10px]",
    testid: "whatsapp-fallback",
  },
  both_urgent: {
    label: "both (urgent)",
    className: "border-rose-500/50 text-rose-200 bg-rose-500/10 text-[10px]",
    testid: "both-urgent",
  },
  none: {
    label: "no channel",
    className: "border-slate-500/40 text-slate-300 bg-slate-500/10 text-[10px]",
    testid: "none",
  },
};

const SEVERITY_STYLE: Record<ActionItem["severity"], string> = {
  urgent: "bg-red-500/20 text-red-300 border-red-500/40",
  high: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  normal: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  low: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

function timeAgo(d?: string | null): string {
  if (!d) return "";
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function TrusteeActionCenterCard() {
  const [items, setItems] = useState<ActionItem[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };
  const [drift, setDrift] = useState<{ scanned: number; backfilled: number; drift: number } | null>(null);
  const [testResult, setTestResult] = useState<{
    severity: string;
    telegram: { attempted: boolean; ok: boolean };
    whatsapp: { attempted: boolean; ok: boolean };
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/sentinel/trustee-actions?limit=50", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const reconcile = useCallback(async () => {
    setReconcileBusy(true);
    try {
      const res = await fetch("/api/sentinel/handoffs/reconcile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lookbackDays: 2 }),
      });
      if (res.ok) {
        const data = await res.json();
        setDrift(data.result ?? null);
        await load();
      }
    } finally {
      setReconcileBusy(false);
    }
  }, [load]);

  const fireTest = useCallback(async (severity: "normal" | "urgent" = "normal") => {
    setTestBusy(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/sentinel/trustee-actions/test", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ severity }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.result) {
        setTestResult({
          severity,
          telegram: data.result.telegram ?? { attempted: false, ok: false },
          whatsapp: data.result.whatsapp ?? { attempted: false, ok: false },
        });
      }
      await load();
    } finally {
      setTestBusy(false);
    }
  }, [load]);

  const channelLabel = (
    sev: string,
    tg: { attempted: boolean; ok: boolean },
    wa: { attempted: boolean; ok: boolean },
  ) => {
    if (tg.attempted && wa.attempted) {
      return sev === "urgent" ? "Both channels (urgent escalation)" : "Telegram + WhatsApp fallback";
    }
    if (tg.attempted && !wa.attempted) return tg.ok ? "Telegram only (primary)" : "Telegram attempted, no fallback";
    if (!tg.attempted && wa.attempted) return "WhatsApp only";
    return "No channel attempted";
  };

  const totalUnread = items.reduce((s, i) => s + i.unread, 0);

  return (
    <Card className="bg-gradient-to-br from-rose-500/5 to-amber-500/5 border-rose-500/20">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-rose-100">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              Trustee Action Center
              {totalUnread > 0 && (
                <Badge className="bg-rose-500/30 text-rose-200 border-rose-500/40">{totalUnread} unread</Badge>
              )}
            </CardTitle>
            <CardDescription>
              Cross-division integrity flags requiring your attention. Dashboard always fires; Telegram is primary, WhatsApp is the backup (fires if Telegram is down or severity = urgent).
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="border-white/10 hover:bg-white/10"
              onClick={load}
              disabled={loading}
              data-testid="button-refresh-trustee-actions"
            >
              <RefreshCw className={"w-3.5 h-3.5 mr-1.5 " + (loading ? "animate-spin" : "")} />
              Refresh
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-amber-500/30 text-amber-200 hover:bg-amber-500/10"
              onClick={reconcile}
              disabled={reconcileBusy}
              data-testid="button-reconcile-handoffs"
            >
              {reconcileBusy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Activity className="w-3.5 h-3.5 mr-1.5" />}
              Reconcile
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/10"
              onClick={() => fireTest("normal")}
              disabled={testBusy}
              data-testid="button-test-trustee-alert"
            >
              {testBusy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1.5" />}
              Test
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-rose-500/30 text-rose-200 hover:bg-rose-500/10"
              onClick={() => fireTest("urgent")}
              disabled={testBusy}
              data-testid="button-test-trustee-alert-urgent"
            >
              {testBusy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1.5" />}
              Test (urgent)
            </Button>
          </div>
        </div>
        {drift && (
          <div className="mt-3 text-xs text-amber-200/80 flex items-center gap-3 flex-wrap">
            <span>Last reconcile:</span>
            <Badge variant="outline" className="border-amber-500/30 text-amber-200">scanned {drift.scanned}</Badge>
            <Badge variant="outline" className="border-emerald-500/30 text-emerald-200">back-filled {drift.backfilled}</Badge>
            <Badge variant="outline" className="border-rose-500/30 text-rose-200">drift {drift.drift}</Badge>
          </div>
        )}
        {testResult && (
          <div
            className="mt-3 text-xs text-cyan-200/80 flex items-center gap-2 flex-wrap"
            data-testid="text-trustee-test-result"
          >
            <span>Last test ({testResult.severity}):</span>
            <Badge
              variant="outline"
              className={
                testResult.telegram.attempted
                  ? testResult.telegram.ok
                    ? "border-emerald-500/30 text-emerald-200"
                    : "border-rose-500/30 text-rose-200"
                  : "border-slate-500/30 text-slate-300"
              }
              data-testid="badge-trustee-test-telegram"
            >
              telegram: {testResult.telegram.attempted ? (testResult.telegram.ok ? "ok" : "failed") : "skipped"}
            </Badge>
            <Badge
              variant="outline"
              className={
                testResult.whatsapp.attempted
                  ? testResult.whatsapp.ok
                    ? "border-emerald-500/30 text-emerald-200"
                    : "border-rose-500/30 text-rose-200"
                  : "border-slate-500/30 text-slate-300"
              }
              data-testid="badge-trustee-test-whatsapp"
            >
              whatsapp: {testResult.whatsapp.attempted ? (testResult.whatsapp.ok ? "ok" : "failed") : "skipped"}
            </Badge>
            <span className="text-cyan-300/80">→ {channelLabel(testResult.severity, testResult.telegram, testResult.whatsapp)}</span>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-rose-300" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2 text-slate-400">
            <ShieldAlert className="w-8 h-8 text-emerald-400/60" />
            <p className="text-sm">All clear — no outstanding trustee actions.</p>
          </div>
        ) : (
          <ScrollArea className="max-h-[420px] pr-2">
            <div className="space-y-2">
              {items.map((item) => {
                const isOpen = expanded.has(item.key);
                return (
                <div
                  key={item.key}
                  className="rounded-lg border border-white/10 bg-black/20 p-3 hover:bg-black/30 transition-colors cursor-pointer"
                  data-testid={`row-trustee-action-${item.alertType}`}
                  onClick={() => toggleExpand(item.key)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className={SEVERITY_STYLE[item.severity]} variant="outline">
                          {item.severity}
                        </Badge>
                        <span className="text-xs uppercase tracking-wider text-slate-400">{item.alertType}</span>
                        {item.fromAgent && (
                          <Badge variant="outline" className="border-white/10 text-slate-300 text-[10px]">
                            from {item.fromAgent}
                          </Badge>
                        )}
                        {item.unread > 0 && (
                          <Badge className="bg-rose-500/30 text-rose-200 border-rose-500/40 text-[10px]">
                            {item.unread} unread
                          </Badge>
                        )}
                        {item.channels && (() => {
                          const badge = CHANNEL_BADGE[item.channels.label] ?? CHANNEL_BADGE.none;
                          const tg = item.channels.telegram ?? { attempted: false, ok: false };
                          const wa = item.channels.whatsapp ?? { attempted: false, ok: false };
                          return (
                            <Badge
                              variant="outline"
                              className={badge.className}
                              data-testid={`badge-trustee-channel-${badge.testid}-${item.alertType}`}
                              title={`telegram: ${tg.attempted ? (tg.ok ? "ok" : "failed") : "skipped"} • whatsapp: ${wa.attempted ? (wa.ok ? "ok" : "failed") : "skipped"}`}
                            >
                              {badge.label}
                            </Badge>
                          );
                        })()}
                      </div>
                      <p className={"mt-1 text-sm font-medium text-white " + (isOpen ? "" : "truncate")}>{item.title}</p>
                      <p className={"mt-0.5 text-xs text-slate-400 " + (isOpen ? "whitespace-pre-wrap" : "line-clamp-2")}>{item.message}</p>
                    </div>
                    <div className="flex flex-col items-end text-right shrink-0">
                      <span className="text-[10px] text-slate-500">{timeAgo(item.lastSeen)}</span>
                      <span className="text-[10px] text-slate-600 mt-0.5">
                        <AlertTriangle className="w-3 h-3 inline -mt-0.5 mr-1" />
                        {item.recipients} recipient{item.recipients === 1 ? "" : "s"}
                      </span>
                      <span className="text-[10px] text-cyan-400/70 mt-1 select-none">
                        {isOpen ? "▲ click to collapse" : "▼ click for full message"}
                      </span>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="mt-3 pt-3 border-t border-white/10 space-y-2 text-xs" onClick={(e) => e.stopPropagation()}>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-300">
                        <div><span className="text-slate-500">Alert type:</span> <span className="font-mono text-cyan-300">{item.alertType}</span></div>
                        <div><span className="text-slate-500">From agent:</span> <span className="text-cyan-300">{item.fromAgent ?? "—"}</span></div>
                        <div><span className="text-slate-500">Entity:</span> <span className="font-mono text-slate-200">{item.entity ?? "—"}</span></div>
                        <div><span className="text-slate-500">Severity:</span> <span className="uppercase">{item.severity}</span></div>
                        <div><span className="text-slate-500">First seen:</span> {new Date(item.firstSeen).toLocaleString()}</div>
                        <div><span className="text-slate-500">Last seen:</span> {new Date(item.lastSeen).toLocaleString()}</div>
                        <div><span className="text-slate-500">Recipients:</span> {item.recipients}</div>
                        <div><span className="text-slate-500">Unread:</span> <span className="text-rose-300">{item.unread}</span></div>
                      </div>
                      {item.channels && (
                        <div className="text-slate-400">
                          <span className="text-slate-500">Channels: </span>
                          telegram <span className={item.channels.telegram?.ok ? "text-emerald-300" : item.channels.telegram?.attempted ? "text-rose-300" : "text-slate-500"}>
                            {item.channels.telegram?.attempted ? (item.channels.telegram.ok ? "✓ delivered" : "✗ failed") : "skipped"}
                          </span>
                          {"  •  "}
                          whatsapp <span className={item.channels.whatsapp?.ok ? "text-emerald-300" : item.channels.whatsapp?.attempted ? "text-rose-300" : "text-slate-500"}>
                            {item.channels.whatsapp?.attempted ? (item.channels.whatsapp.ok ? "✓ delivered" : "✗ failed") : "skipped"}
                          </span>
                        </div>
                      )}
                      <div className="rounded bg-black/40 border border-white/5 p-2 max-h-64 overflow-auto">
                        <pre className="whitespace-pre-wrap text-slate-200 font-sans text-xs leading-relaxed">{item.message}</pre>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Sample message ID: <code className="text-slate-400">{item.sampleId}</code>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
