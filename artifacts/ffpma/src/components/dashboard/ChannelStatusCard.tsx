import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Send, Radio } from "lucide-react";

type ChannelKey = "dashboard" | "telegram" | "whatsapp";

interface ChannelStatus {
  channel: ChannelKey;
  configured: boolean;
  reachable: boolean;
  detail: string;
  provider?: string | null;
  recipient?: string | null;
  lastTestAt?: string | null;
  lastTestOk?: boolean | null;
}

interface ChannelStatusResponse {
  channels: ChannelStatus[];
  checkedAt: string;
}

interface TestResult {
  severity: string;
  dashboard?: { recipients: number; created: number };
  telegram: { attempted: boolean; ok: boolean };
  whatsapp: { attempted: boolean; ok: boolean };
}

const CHANNEL_LABEL: Record<ChannelKey, string> = {
  dashboard: "Dashboard",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

function timeAgo(d?: string | null): string {
  if (!d) return "never";
  const ms = Date.now() - new Date(d).getTime();
  if (ms < 0) return "just now";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function pillClass(s: ChannelStatus): string {
  if (s.reachable) return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
  if (s.configured) return "bg-rose-500/20 text-rose-300 border-rose-500/40";
  return "bg-slate-500/20 text-slate-300 border-slate-500/40";
}

function pillLabel(s: ChannelStatus): string {
  if (s.reachable) return "live";
  if (s.configured) return "unreachable";
  if (s.channel === "whatsapp") return "disabled";
  return "not configured";
}

export function ChannelStatusCard() {
  const [data, setData] = useState<ChannelStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [testBusy, setTestBusy] = useState(false);
  const [lastTest, setLastTest] = useState<TestResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/sentinel/channels/status", { credentials: "include" });
      if (res.ok) setData(await res.json());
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

  const sendTest = useCallback(async () => {
    setTestBusy(true);
    setLastTest(null);
    try {
      const res = await fetch("/api/sentinel/trustee-actions/test", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ severity: "normal", message: "Channel-status test alert from Trustee dashboard." }),
      });
      const body = await res.json().catch(() => ({}));
      if (body?.result) {
        setLastTest({
          severity: "normal",
          dashboard: body.result.dashboard,
          telegram: body.result.telegram ?? { attempted: false, ok: false },
          whatsapp: body.result.whatsapp ?? { attempted: false, ok: false },
        });
      }
      await load();
    } finally {
      setTestBusy(false);
    }
  }, [load]);

  const channels = data?.channels ?? [];

  return (
    <Card className="bg-gradient-to-br from-emerald-500/5 to-cyan-500/5 border-emerald-500/20">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-emerald-100">
              <Radio className="w-5 h-5 text-emerald-400" />
              Alert Channel Status
            </CardTitle>
            <CardDescription>
              At-a-glance view of which trustee alert channels are configured and reachable right now.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="border-white/10 hover:bg-white/10"
              onClick={load}
              disabled={loading}
              data-testid="button-refresh-channel-status"
            >
              <RefreshCw className={"w-3.5 h-3.5 mr-1.5 " + (loading ? "animate-spin" : "")} />
              Refresh
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/10"
              onClick={sendTest}
              disabled={testBusy}
              data-testid="button-send-test-alert"
            >
              {testBusy ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1.5" />}
              Send test alert
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading && channels.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-300" />
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {channels.map((c) => (
              <div
                key={c.channel}
                className="rounded-lg border border-white/10 bg-black/20 p-3"
                data-testid={`row-channel-${c.channel}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-white">{CHANNEL_LABEL[c.channel]}</span>
                  <Badge className={pillClass(c)} variant="outline" data-testid={`pill-channel-${c.channel}`}>
                    {pillLabel(c)}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-400">{c.detail}</p>
                <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                  {c.provider && (
                    <>
                      <span className="text-slate-500">provider</span>
                      <span className="text-slate-300 truncate">{c.provider}</span>
                    </>
                  )}
                  {c.recipient && (
                    <>
                      <span className="text-slate-500">recipient</span>
                      <span className="text-slate-300 truncate">{c.recipient}</span>
                    </>
                  )}
                  <span className="text-slate-500">last test</span>
                  <span
                    className={
                      c.lastTestOk === false
                        ? "text-rose-300"
                        : c.lastTestAt
                          ? "text-emerald-300"
                          : "text-slate-500"
                    }
                    data-testid={`text-channel-last-test-${c.channel}`}
                  >
                    {timeAgo(c.lastTestAt)}
                    {c.lastTestAt ? (c.lastTestOk ? " ✓" : " ✗") : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {lastTest && (
          <div
            className="mt-3 text-xs text-cyan-200/80 flex items-center gap-2 flex-wrap"
            data-testid="text-channel-test-result"
          >
            <span>Last test fan-out:</span>
            <Badge variant="outline" className="border-emerald-500/30 text-emerald-200">
              dashboard: {lastTest.dashboard?.created ? "ok" : "skipped"}
            </Badge>
            <Badge
              variant="outline"
              className={
                lastTest.telegram.attempted
                  ? lastTest.telegram.ok
                    ? "border-emerald-500/30 text-emerald-200"
                    : "border-rose-500/30 text-rose-200"
                  : "border-slate-500/30 text-slate-300"
              }
            >
              telegram: {lastTest.telegram.attempted ? (lastTest.telegram.ok ? "ok" : "failed") : "skipped"}
            </Badge>
            <Badge
              variant="outline"
              className={
                lastTest.whatsapp.attempted
                  ? lastTest.whatsapp.ok
                    ? "border-emerald-500/30 text-emerald-200"
                    : "border-rose-500/30 text-rose-200"
                  : "border-slate-500/30 text-slate-300"
              }
            >
              whatsapp: {lastTest.whatsapp.attempted ? (lastTest.whatsapp.ok ? "ok" : "failed") : "skipped"}
            </Badge>
          </div>
        )}

        {data?.checkedAt && (
          <p className="mt-3 text-[10px] text-slate-600">Checked {timeAgo(data.checkedAt)}</p>
        )}
      </CardContent>
    </Card>
  );
}
