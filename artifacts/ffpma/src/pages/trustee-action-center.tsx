/**
 * Phase 3 — Trustee Action Center (operator mirror of OPENCLAW).
 *
 * Five panels mirroring exactly what the VPS-side OPENCLAW sees via
 * the bridge contract:
 *
 *   1. Inbox      — recent agent_event_log entries (ack-able)
 *   2. Promises   — agent_promises with lifecycle status (nudge-able)
 *   3. Roster     — every agent + queue depth + promise breakdown
 *   4. Handoffs   — cross_division_handoffs + pickups
 *   5. Drive Health — drive.* event volume over the last 24h
 *
 * All reads land on /api/trustee-action-center/* which is operator-
 * auth'd (admin or trustee role). Polling: 15s default; refresh button
 * for an immediate pull.
 */
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import {
  RefreshCw,
  Inbox as InboxIcon,
  Clock,
  Users,
  GitBranch,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';

const POLL_MS = 15_000;

const PRIORITY_COLOR: Record<string, string> = {
  urgent: 'bg-red-500/20 text-red-300 border-red-500/30',
  high: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  normal: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
  low: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
};

const PROMISE_STATUS_COLOR: Record<string, string> = {
  open: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  at_risk: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  breached: 'bg-red-500/20 text-red-300 border-red-500/30',
  delivered: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  cancelled: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
};

const HANDOFF_STATE_COLOR: Record<string, string> = {
  open: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  picked_up: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  derived: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  completed: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  overdue: 'bg-red-500/20 text-red-300 border-red-500/30',
};

type InboxEvent = {
  id: string;
  cursor: string;
  type: string;
  sourceAgent: string | null;
  priority: string;
  payload: Record<string, unknown>;
  emittedAt: string;
  ackedAt: string | null;
};

type Promise_ = {
  id: string;
  agentId: string;
  summary: string;
  detail: string | null;
  dueAt: string;
  status: string;
  deliveryRef: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

type RosterAgent = {
  agentId: string;
  division: string;
  isActive: boolean;
  openPromises: number;
  atRiskPromises: number;
  breachedPromises: number;
  deliveredPromises: number;
  inFlightWork: number;
};

type Handoff = {
  id: string;
  sourceAgent: string;
  sourceDivision: string;
  state: string;
  driveUrl: string | null;
  consumerAgents: string[];
  slaMinutes: number;
  deadline: string | null;
  createdAt: string;
  pickups: Array<{ consumerAgent: string; status: string }>;
};

function fmtAge(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function PriorityBadge({ priority }: { priority: string }) {
  return <Badge variant="outline" className={PRIORITY_COLOR[priority] ?? PRIORITY_COLOR.normal}>{priority}</Badge>;
}

// ---- Panel: Inbox ---------------------------------------------------------

function InboxPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [onlyUnacked, setOnlyUnacked] = useState(false);
  const { data, isLoading } = useQuery<{ events: InboxEvent[]; total: number; acked: number }>({
    queryKey: ['/api/trustee-action-center/inbox', String(onlyUnacked)],
    queryFn: async () => {
      const r = await apiRequest('GET', `/api/trustee-action-center/inbox?limit=100&onlyUnacked=${onlyUnacked}`);
      return r.json();
    },
    refetchInterval: POLL_MS,
  });

  const ack = useMutation({
    mutationFn: async (id: string) => apiRequest('POST', `/api/trustee-action-center/inbox/${id}/ack`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/inbox'] });
      toast({ title: 'Event acknowledged' });
    },
    onError: (e: any) => toast({ title: 'Ack failed', description: String(e?.message ?? e), variant: 'destructive' }),
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {isLoading ? 'loading…' : `${data?.acked ?? 0} / ${data?.total ?? 0} acked`}
        </div>
        <Button variant="outline" size="sm" onClick={() => setOnlyUnacked((v) => !v)}>
          {onlyUnacked ? 'Show all' : 'Only unacked'}
        </Button>
      </div>
      <ScrollArea className="h-[600px] rounded-md border">
        <div className="divide-y">
          {(data?.events ?? []).map((e) => (
            <div key={e.id} className="flex items-start gap-3 p-3" data-testid={`inbox-row-${e.id}`}>
              <PriorityBadge priority={e.priority} />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs">{e.type}</span>
                  {e.sourceAgent && <span className="text-xs text-muted-foreground">{e.sourceAgent}</span>}
                  <span className="text-xs text-muted-foreground ml-auto">{fmtAge(e.emittedAt)}</span>
                </div>
                <pre className="mt-1 text-xs whitespace-pre-wrap break-words text-muted-foreground">
                  {JSON.stringify(e.payload, null, 0).slice(0, 240)}
                </pre>
              </div>
              {e.ackedAt ? (
                <Badge variant="outline" className="bg-emerald-500/10 text-emerald-300 border-emerald-500/30">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> acked
                </Badge>
              ) : (
                <Button size="sm" variant="outline" disabled={ack.isPending} onClick={() => ack.mutate(e.id)} data-testid={`ack-${e.id}`}>
                  Ack
                </Button>
              )}
            </div>
          ))}
          {!isLoading && (data?.events?.length ?? 0) === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">no events</div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---- Panel: Promises ------------------------------------------------------

function PromisesPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [status, setStatus] = useState<string>('');
  const { data, isLoading } = useQuery<{ promises: Promise_[]; countsByStatus: Record<string, number> }>({
    queryKey: ['/api/trustee-action-center/promises', status],
    queryFn: async () => {
      const url = `/api/trustee-action-center/promises${status ? `?status=${status}` : ''}`;
      const r = await apiRequest('GET', url);
      return r.json();
    },
    refetchInterval: POLL_MS,
  });

  const nudge = useMutation({
    mutationFn: async (id: string) =>
      apiRequest('POST', `/api/trustee-action-center/promises/${id}/nudge`, { reason: 'operator nudge' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/promises'] });
      toast({ title: 'Promise nudged' });
    },
    onError: (e: any) => toast({ title: 'Nudge failed', description: String(e?.message ?? e), variant: 'destructive' }),
  });

  const counts = data?.countsByStatus ?? {};

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {['', 'open', 'at_risk', 'breached', 'delivered'].map((s) => (
          <Button
            key={s || 'all'}
            variant={status === s ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatus(s)}
            data-testid={`promise-filter-${s || 'all'}`}
          >
            {s || 'all'}
            {s && counts[s] !== undefined ? <span className="ml-1 opacity-70">({counts[s]})</span> : null}
          </Button>
        ))}
      </div>
      <ScrollArea className="h-[600px] rounded-md border">
        <div className="divide-y">
          {(data?.promises ?? []).map((p) => (
            <div key={p.id} className="flex items-start gap-3 p-3" data-testid={`promise-row-${p.id}`}>
              <Badge variant="outline" className={PROMISE_STATUS_COLOR[p.status] ?? ''}>{p.status}</Badge>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-medium text-sm">{p.agentId}</span>
                  <span className="text-xs text-muted-foreground">due {fmtAge(p.dueAt)}</span>
                </div>
                <div className="text-sm">{p.summary}</div>
                {p.detail && <div className="text-xs text-muted-foreground mt-0.5">{p.detail}</div>}
              </div>
              {p.status === 'open' && (
                <Button size="sm" variant="outline" disabled={nudge.isPending} onClick={() => nudge.mutate(p.id)} data-testid={`nudge-${p.id}`}>
                  Nudge
                </Button>
              )}
            </div>
          ))}
          {!isLoading && (data?.promises?.length ?? 0) === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">no promises</div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---- Panel: Roster --------------------------------------------------------

function RosterPanel() {
  const { data, isLoading } = useQuery<{ agents: RosterAgent[]; capturedAt: string }>({
    queryKey: ['/api/trustee-action-center/roster'],
    queryFn: async () => (await apiRequest('GET', '/api/trustee-action-center/roster')).json(),
    refetchInterval: POLL_MS,
  });

  const byDivision = new Map<string, RosterAgent[]>();
  for (const a of data?.agents ?? []) {
    const arr = byDivision.get(a.division) ?? [];
    arr.push(a);
    byDivision.set(a.division, arr);
  }

  return (
    <ScrollArea className="h-[640px] rounded-md border">
      <div className="p-3 space-y-4">
        {[...byDivision.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([div, agents]) => (
          <div key={div}>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{div}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {agents.map((a) => (
                <div key={a.agentId} className="border rounded-md p-3 space-y-1" data-testid={`roster-${a.agentId}`}>
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium text-sm">{a.agentId}</span>
                    {a.isActive ? (
                      <Badge variant="outline" className="bg-emerald-500/10 text-emerald-300 border-emerald-500/30">live</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-zinc-500/10 text-zinc-400 border-zinc-500/30">idle</Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>open {a.openPromises}</span>
                    {a.atRiskPromises > 0 && <span className="text-amber-300">at-risk {a.atRiskPromises}</span>}
                    {a.breachedPromises > 0 && <span className="text-red-300">breached {a.breachedPromises}</span>}
                    <span>queue {a.inFlightWork}</span>
                    <span>delivered {a.deliveredPromises}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        {!isLoading && (data?.agents?.length ?? 0) === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">no agents</div>
        )}
      </div>
    </ScrollArea>
  );
}

// ---- Panel: Handoffs ------------------------------------------------------

function HandoffsPanel() {
  const { data, isLoading } = useQuery<{ handoffs: Handoff[] }>({
    queryKey: ['/api/trustee-action-center/handoffs'],
    queryFn: async () => (await apiRequest('GET', '/api/trustee-action-center/handoffs')).json(),
    refetchInterval: POLL_MS,
  });

  return (
    <ScrollArea className="h-[640px] rounded-md border">
      <div className="divide-y">
        {(data?.handoffs ?? []).map((h) => (
          <div key={h.id} className="p-3 space-y-1" data-testid={`handoff-${h.id}`}>
            <div className="flex items-baseline gap-2 flex-wrap">
              <Badge variant="outline" className={HANDOFF_STATE_COLOR[h.state] ?? ''}>{h.state}</Badge>
              <span className="text-sm font-medium">{h.sourceAgent}</span>
              <span className="text-xs text-muted-foreground">→ {h.consumerAgents.join(', ')}</span>
              <span className="text-xs text-muted-foreground ml-auto">{fmtAge(h.createdAt)}</span>
            </div>
            {h.pickups.length > 0 && (
              <div className="text-xs text-muted-foreground flex flex-wrap gap-2 pl-2">
                {h.pickups.map((p, i) => (
                  <span key={`${p.consumerAgent}-${i}`}>
                    {p.consumerAgent}:{p.status}
                  </span>
                ))}
              </div>
            )}
            {h.driveUrl && (
              <a href={h.driveUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:underline pl-2 block">
                {h.driveUrl}
              </a>
            )}
          </div>
        ))}
        {!isLoading && (data?.handoffs?.length ?? 0) === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">no handoffs</div>
        )}
      </div>
    </ScrollArea>
  );
}

// ---- Panel: Drive Health --------------------------------------------------

function DriveHealthPanel() {
  const { data, isLoading } = useQuery<{
    windowHours: number;
    countsByType: Record<string, number>;
    recent: Array<{ id: string; type: string; sourceAgent: string | null; payload: any; emittedAt: string }>;
  }>({
    queryKey: ['/api/trustee-action-center/drive-health'],
    queryFn: async () => (await apiRequest('GET', '/api/trustee-action-center/drive-health')).json(),
    refetchInterval: POLL_MS,
  });

  const counts = Object.entries(data?.countsByType ?? {});

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {counts.length === 0 && !isLoading && (
          <div className="col-span-full text-sm text-muted-foreground">no drive events in the last 24h</div>
        )}
        {counts.map(([type, c]) => (
          <Card key={type}>
            <CardContent className="p-3">
              <div className="text-xs text-muted-foreground font-mono">{type}</div>
              <div className="text-2xl font-bold">{c}</div>
            </CardContent>
          </Card>
        ))}
      </div>
      <ScrollArea className="h-[440px] rounded-md border">
        <div className="divide-y">
          {(data?.recent ?? []).map((r) => (
            <div key={r.id} className="p-3" data-testid={`drive-event-${r.id}`}>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs">{r.type}</span>
                {r.sourceAgent && <span className="text-xs text-muted-foreground">{r.sourceAgent}</span>}
                <span className="text-xs text-muted-foreground ml-auto">{fmtAge(r.emittedAt)}</span>
              </div>
              <pre className="mt-1 text-xs whitespace-pre-wrap break-words text-muted-foreground">
                {JSON.stringify(r.payload, null, 0).slice(0, 200)}
              </pre>
            </div>
          ))}
          {!isLoading && (data?.recent?.length ?? 0) === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">no recent drive events</div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---- Top-level page ------------------------------------------------------

export default function TrusteeActionCenter() {
  const qc = useQueryClient();
  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/inbox'] });
    qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/promises'] });
    qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/roster'] });
    qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/handoffs'] });
    qc.invalidateQueries({ queryKey: ['/api/trustee-action-center/drive-health'] });
  };

  return (
    <div className="container mx-auto py-6 px-4 space-y-4">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-bold">Trustee Action Center</h1>
          <p className="text-sm text-muted-foreground">
            Mirror of what OPENCLAW sees via the bridge contract. Polls every 15 seconds.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refreshAll} data-testid="refresh-all">
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      <Tabs defaultValue="inbox" className="space-y-3">
        <TabsList className="grid grid-cols-5 w-full">
          <TabsTrigger value="inbox" data-testid="tab-inbox">
            <InboxIcon className="h-4 w-4 mr-2" /> Inbox
          </TabsTrigger>
          <TabsTrigger value="promises" data-testid="tab-promises">
            <Clock className="h-4 w-4 mr-2" /> Promises
          </TabsTrigger>
          <TabsTrigger value="roster" data-testid="tab-roster">
            <Users className="h-4 w-4 mr-2" /> Roster
          </TabsTrigger>
          <TabsTrigger value="handoffs" data-testid="tab-handoffs">
            <GitBranch className="h-4 w-4 mr-2" /> Handoffs
          </TabsTrigger>
          <TabsTrigger value="drive" data-testid="tab-drive">
            <HardDrive className="h-4 w-4 mr-2" /> Drive Health
          </TabsTrigger>
        </TabsList>

        <TabsContent value="inbox">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Event Inbox</CardTitle>
            </CardHeader>
            <CardContent>
              <InboxPanel />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="promises">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Promises</CardTitle>
            </CardHeader>
            <CardContent>
              <PromisesPanel />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="roster">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Agent Roster</CardTitle>
            </CardHeader>
            <CardContent>
              <RosterPanel />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="handoffs">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Cross-Division Handoffs</CardTitle>
            </CardHeader>
            <CardContent>
              <HandoffsPanel />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="drive">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Drive Health (last 24h)</CardTitle>
            </CardHeader>
            <CardContent>
              <DriveHealthPanel />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <div className="text-xs text-muted-foreground">
        <AlertTriangle className="inline h-3 w-3 mr-1 text-amber-400" />
        Read-only mirror — write actions (run agent, pause agent, send direct message, implement) are routed through OPENCLAW on the VPS.
      </div>
    </div>
  );
}
