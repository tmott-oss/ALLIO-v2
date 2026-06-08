import { useEffect, useState, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { MessageCircle, RefreshCw, RotateCw, Loader2, CheckCircle2, CheckCheck, Eye, AlertCircle, Clock } from "lucide-react";

interface OutboxRow {
  id: string;
  toRecipient: string;
  body: string;
  provider: string;
  providerMessageId: string | null;
  priority: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  lastAttemptAt: string | null;
  alert?: {
    isFallback: boolean;
    alertType: string | null;
    severity: string | null;
    telegramOk: boolean | null;
  } | null;
}

const WHATSAPP_RETRY_MAX_ATTEMPTS = 5;

interface OutboxStatus {
  provider: "meta" | "twilio" | "none";
  configured: boolean;
  recipient: string | null;
}

const STATUS_STYLE: Record<string, string> = {
  sent: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  delivered: "bg-cyan-500/20 text-cyan-200 border-cyan-500/40",
  read: "bg-violet-500/20 text-violet-200 border-violet-500/40",
  pending: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  failed: "bg-red-500/20 text-red-300 border-red-500/40",
};

function StatusIcon({ status }: { status: string }) {
  if (status === "read") return <Eye className="w-3.5 h-3.5 text-violet-200" />;
  if (status === "delivered") return <CheckCheck className="w-3.5 h-3.5 text-cyan-200" />;
  if (status === "sent") return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />;
  if (status === "pending") return <Clock className="w-3.5 h-3.5 text-amber-300" />;
  return <AlertCircle className="w-3.5 h-3.5 text-red-300" />;
}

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

function absoluteLocal(d?: string | null): string {
  if (!d) return "";
  try {
    return new Date(d).toLocaleString();
  } catch {
    return "";
  }
}

interface TimelineSegment {
  key: string;
  label: string;
  iso: string;
}

function buildTimeline(row: OutboxRow): TimelineSegment[] {
  const segs: TimelineSegment[] = [];
  if (row.createdAt) segs.push({ key: "queued", label: `queued ${timeAgo(row.createdAt)}`, iso: row.createdAt });
  if (row.status === "failed") {
    const failedAt = row.lastAttemptAt || row.createdAt;
    if (failedAt) segs.push({ key: "failed", label: `failed ${timeAgo(failedAt)}`, iso: failedAt });
    return segs;
  }
  if (row.sentAt) segs.push({ key: "sent", label: `sent ${timeAgo(row.sentAt)}`, iso: row.sentAt });
  if (row.deliveredAt) segs.push({ key: "delivered", label: `delivered ${timeAgo(row.deliveredAt)}`, iso: row.deliveredAt });
  if (row.readAt) segs.push({ key: "read", label: `read ${timeAgo(row.readAt)}`, iso: row.readAt });
  return segs;
}

export function WhatsAppOutboxCard() {
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [status, setStatus] = useState<OutboxStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState<Record<string, boolean>>({});
  const [retryNote, setRetryNote] = useState<{ id: string; ok: boolean; message: string } | null>(null);
  const [timelineOpen, setTimelineOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/sentinel/whatsapp/recent?limit=50", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setRows(data.rows || []);
        setStatus(data.status || null);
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

  const retry = useCallback(
    async (id: string) => {
      setRetrying((prev) => ({ ...prev, [id]: true }));
      setRetryNote(null);
      try {
        const res = await fetch(`/api/sentinel/whatsapp/${id}/retry`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
        });
        const data = await res.json().catch(() => ({}));
        const result = data?.result ?? {};
        setRetryNote({
          id,
          ok: !!data?.success,
          message: data?.success
            ? `Re-sent via ${result.providerMessageId ? "provider" : "send"}.`
            : result.reason || "Retry failed.",
        });
        await load();
      } catch (err: any) {
        setRetryNote({ id, ok: false, message: err?.message || "Retry failed." });
      } finally {
        setRetrying((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    },
    [load],
  );

  const failedCount = rows.filter((r) => r.status === "failed").length;
  const fallbackCount = rows.filter((r) => r.alert?.isFallback).length;

  return (
    <Card className="bg-gradient-to-br from-emerald-500/5 to-cyan-500/5 border-emerald-500/20">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-emerald-100">
              <MessageCircle className="w-5 h-5 text-emerald-400" />
              WhatsApp Outbox
              {failedCount > 0 && (
                <Badge className="bg-red-500/30 text-red-200 border-red-500/40">
                  {failedCount} failed
                </Badge>
              )}
              {fallbackCount > 0 && (
                <Badge
                  className="bg-amber-500/30 text-amber-200 border-amber-500/40"
                  data-testid="badge-whatsapp-fallback-count"
                >
                  {fallbackCount} telegram fallback
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Recent WhatsApp delivery attempts. Retry failed sends with the current provider.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {status && (
              <Badge
                variant="outline"
                className={
                  status.configured
                    ? "border-emerald-500/30 text-emerald-200"
                    : "border-slate-500/30 text-slate-300"
                }
                data-testid="badge-whatsapp-provider"
              >
                {status.configured ? `provider: ${status.provider}` : "disabled"}
              </Badge>
            )}
            <Button
              size="sm"
              variant="outline"
              className="border-white/10 hover:bg-white/10"
              onClick={load}
              disabled={loading}
              data-testid="button-refresh-whatsapp-outbox"
            >
              <RefreshCw className={"w-3.5 h-3.5 mr-1.5 " + (loading ? "animate-spin" : "")} />
              Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {status && !status.configured && (
          <div
            className="mb-3 text-xs rounded-md px-3 py-2 border bg-slate-500/10 border-slate-500/30 text-slate-300"
            data-testid="text-whatsapp-disabled-note"
          >
            WhatsApp is turned off. Trustee alerts are delivered via Telegram. To re-enable WhatsApp
            later, configure a provider (Meta or Twilio) and the trustee number.
          </div>
        )}
        {retryNote && (
          <div
            className={
              "mb-3 text-xs rounded-md px-3 py-2 border " +
              (retryNote.ok
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                : "bg-red-500/10 border-red-500/30 text-red-200")
            }
            data-testid="text-whatsapp-retry-note"
          >
            {retryNote.message}
          </div>
        )}
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-300" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2 text-slate-400">
            <MessageCircle className="w-8 h-8 text-emerald-400/60" />
            <p className="text-sm">No WhatsApp messages have been queued yet.</p>
          </div>
        ) : (
          <ScrollArea className="max-h-[420px] pr-2">
            <div className="space-y-2">
              {rows.map((row) => {
                const isRetrying = !!retrying[row.id];
                const canRetry = row.status === "failed" || row.status === "pending";
                const maxedOut = row.status === "failed" && row.attempts >= WHATSAPP_RETRY_MAX_ATTEMPTS;
                const isFallback = !!row.alert?.isFallback;
                return (
                  <div
                    key={row.id}
                    className={
                      "rounded-lg border p-3 transition-colors " +
                      (isFallback
                        ? "border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10"
                        : "border-white/10 bg-black/20 hover:bg-black/30")
                    }
                    data-testid={`row-whatsapp-outbox-${row.id}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge className={STATUS_STYLE[row.status] ?? STATUS_STYLE.failed} variant="outline">
                            <StatusIcon status={row.status} />
                            <span className="ml-1">{row.status}</span>
                          </Badge>
                          <Badge variant="outline" className="border-white/10 text-slate-300 text-[10px]">
                            {row.provider}
                          </Badge>
                          {row.priority && (
                            <Badge variant="outline" className="border-white/10 text-slate-300 text-[10px]">
                              {row.priority}
                            </Badge>
                          )}
                          {isFallback && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/50 text-amber-200 bg-amber-500/10 text-[10px]"
                              data-testid={`badge-whatsapp-fallback-${row.id}`}
                              title={
                                row.alert?.telegramOk === false
                                  ? "Telegram delivery failed — WhatsApp picked up the slack."
                                  : "Telegram was skipped/muted — WhatsApp carried this alert."
                              }
                            >
                              telegram fallback
                              {row.alert?.alertType ? ` · ${row.alert.alertType}` : ""}
                            </Badge>
                          )}
                          <span className="text-[10px] text-slate-500">
                            attempts: {row.attempts}/{WHATSAPP_RETRY_MAX_ATTEMPTS}
                          </span>
                          {maxedOut && (
                            <Badge
                              variant="outline"
                              className="border-red-500/40 text-red-200 bg-red-500/10 text-[10px]"
                              data-testid={`badge-whatsapp-maxretries-${row.id}`}
                            >
                              auto-retry exhausted
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-400 truncate">to {row.toRecipient}</p>
                        <p className="mt-0.5 text-sm text-white line-clamp-2">{row.body}</p>
                        {(() => {
                          const segments = buildTimeline(row);
                          if (segments.length === 0) return null;
                          const expanded = !!timelineOpen[row.id];
                          return (
                            <div className="mt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setTimelineOpen((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                                }
                                aria-expanded={expanded}
                                aria-controls={`whatsapp-timeline-abs-${row.id}`}
                                className="text-left text-[10px] text-slate-400 hover:text-slate-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400/50 rounded"
                                data-testid={`text-whatsapp-timeline-${row.id}`}
                              >
                                {segments.map((seg, idx) => {
                                  const abs = absoluteLocal(seg.iso);
                                  return (
                                    <span key={seg.key}>
                                      {idx > 0 && <span className="text-slate-600"> · </span>}
                                      <time
                                        dateTime={seg.iso}
                                        title={abs}
                                        aria-label={abs ? `${seg.label} (at ${abs})` : seg.label}
                                      >
                                        {seg.label}
                                      </time>
                                    </span>
                                  );
                                })}
                              </button>
                              <ul
                                id={`whatsapp-timeline-abs-${row.id}`}
                                className={
                                  "text-[10px] text-slate-500 mt-0.5 space-y-0.5 " +
                                  (expanded ? "block" : "block sm:hidden")
                                }
                                data-testid={`text-whatsapp-timeline-absolute-${row.id}`}
                              >
                                {segments.map((seg) => (
                                  <li key={seg.key}>
                                    <span className="text-slate-600">{seg.key}:</span>{" "}
                                    <time dateTime={seg.iso}>{absoluteLocal(seg.iso)}</time>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })()}
                        {row.lastError && (
                          <p className="mt-1 text-xs text-red-300/90 line-clamp-2" data-testid={`text-whatsapp-error-${row.id}`}>
                            {row.lastError}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        {canRetry && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/10 h-7 px-2 text-xs"
                            onClick={() => retry(row.id)}
                            disabled={isRetrying}
                            data-testid={`button-retry-whatsapp-${row.id}`}
                          >
                            {isRetrying ? (
                              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            ) : (
                              <RotateCw className="w-3 h-3 mr-1" />
                            )}
                            Retry
                          </Button>
                        )}
                      </div>
                    </div>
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
