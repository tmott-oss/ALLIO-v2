import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RefreshCw, Zap, DollarSign, Database, Shield, Clock, TrendingUp, Server, Bot, Activity } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const BASE = import.meta.env.BASE_URL || "/";
const api = (path: string) => `${BASE}api/ai-infrastructure${path}`;

interface DashboardData {
  timestamp: string;
  providerChainOrder: string[];
  health: any;
  usage: any;
  cache: any;
  queues: any;
  rateLimits: any;
  circuitBreakers: any;
  agentAssignments: Record<string, { provider: string; model: string; agents: string[] }>;
}

export default function AIInfrastructurePage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const { toast } = useToast();

  const fetchData = async () => {
    setLoading(true);
    try {
      const [dashRes, usageRes] = await Promise.all([
        fetch(api("/dashboard"), { credentials: "include" }),
        fetch(api(`/usage?period=${period}`), { credentials: "include" }),
      ]);
      const dash = await dashRes.json();
      const usage = await usageRes.json();
      setData({ ...dash, usage });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [period]);

  const clearCache = async () => {
    try {
      const res = await fetch(api("/cache/clear"), { method: "POST", credentials: "include" });
      const result = await res.json();
      toast({ title: "Cache Cleared", description: result.message });
      fetchData();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data) return null;

  const { health, usage, cache, queues, circuitBreakers, agentAssignments, providerChainOrder } = data;

  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">AI Infrastructure</h1>
          <p className="text-muted-foreground">Provider health, costs, caching, and queue management</p>
        </div>
        <Button variant="outline" onClick={fetchData} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-500" />
              <span className="text-sm text-muted-foreground">Total Calls</span>
            </div>
            <p className="text-2xl font-bold mt-1">{usage?.totals?.totalCalls || 0}</p>
            <p className="text-xs text-muted-foreground">{period === "day" ? "Today" : period === "week" ? "This Week" : "This Month"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-500" />
              <span className="text-sm text-muted-foreground">Estimated Cost</span>
            </div>
            <p className="text-2xl font-bold mt-1">${usage?.totals?.totalCost || "0.00"}</p>
            <p className="text-xs text-muted-foreground">Projected: ${usage?.totals?.projectedMonthlyCost || "0"}/mo</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-purple-500" />
              <span className="text-sm text-muted-foreground">Cache Hit Rate</span>
            </div>
            <p className="text-2xl font-bold mt-1">{cache?.hitRate || 0}%</p>
            <p className="text-xs text-muted-foreground">{cache?.hits || 0} hits / {cache?.misses || 0} misses</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-orange-500" />
              <span className="text-sm text-muted-foreground">Avg Latency</span>
            </div>
            <p className="text-2xl font-bold mt-1">{usage?.totals?.avgLatency || 0}ms</p>
            <p className="text-xs text-muted-foreground">Success Rate: {usage?.totals?.successRate || 0}%</p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="providers">
        <TabsList>
          <TabsTrigger value="providers">Providers</TabsTrigger>
          <TabsTrigger value="costs">Cost Breakdown</TabsTrigger>
          <TabsTrigger value="agents">Agent Assignments</TabsTrigger>
          <TabsTrigger value="queues">Queues & Limits</TabsTrigger>
          <TabsTrigger value="cache">Cache</TabsTrigger>
        </TabsList>

        <TabsContent value="providers" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Server className="h-5 w-5" />
                Provider Chain: {providerChainOrder?.join(" → ")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.entries(health?.providers || {}).map(([name, prov]: [string, any]) => (
                  <Card key={name} className={`border ${prov.available ? "border-green-200" : "border-red-200"}`}>
                    <CardContent className="pt-4">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-semibold uppercase">{name}</span>
                        <Badge variant={prov.available ? "default" : "destructive"}>
                          {prov.available ? "Online" : "Offline"}
                        </Badge>
                      </div>
                      <div className="space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Calls</span>
                          <span>{prov.recentCalls}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Success Rate</span>
                          <span className={prov.successRate < 80 ? "text-red-500" : "text-green-600"}>{prov.successRate}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Avg Latency</span>
                          <span>{prov.averageLatencyMs}ms</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Avg Quality</span>
                          <span>{prov.averageQualityScore}/100</span>
                        </div>
                      </div>
                      <div className="mt-2">
                        <span className="text-xs text-muted-foreground">Models: </span>
                        <span className="text-xs">{prov.models?.map((m: any) => m.model).join(", ")}</span>
                      </div>
                      {circuitBreakers?.[name] && (
                        <div className="mt-2 pt-2 border-t">
                          <div className="flex items-center gap-2">
                            <Shield className="h-3 w-3" />
                            <span className="text-xs">
                              Circuit: <Badge variant={circuitBreakers[name].state === "CLOSED" ? "outline" : "destructive"} className="text-xs">
                                {circuitBreakers[name].state}
                              </Badge>
                            </span>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="costs" className="space-y-4">
          <div className="flex gap-2 mb-4">
            {(["day", "week", "month"] as const).map(p => (
              <Button key={p} variant={period === p ? "default" : "outline"} size="sm" onClick={() => setPeriod(p)}>
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><TrendingUp className="h-4 w-4" /> Cost by Provider</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {(usage?.byProvider || []).map((p: any) => (
                    <div key={p.provider} className="flex items-center justify-between py-2 border-b last:border-0">
                      <div>
                        <span className="font-medium uppercase">{p.provider}</span>
                        <span className="text-xs text-muted-foreground ml-2">({p.calls} calls)</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-bold">${parseFloat(p.totalCost).toFixed(4)}</span>
                        <div className="text-xs text-muted-foreground">{p.avgLatency}ms avg | {p.successRate}% success</div>
                      </div>
                    </div>
                  ))}
                  {(!usage?.byProvider?.length) && <p className="text-sm text-muted-foreground">No usage data yet</p>}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><Zap className="h-4 w-4" /> Cost by Call Type</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {(usage?.byCallType || []).map((t: any) => (
                    <div key={t.callType} className="flex items-center justify-between py-2 border-b last:border-0">
                      <span className="font-medium">{t.callType}</span>
                      <div className="text-right">
                        <span className="font-mono font-bold">${parseFloat(t.totalCost).toFixed(4)}</span>
                        <span className="text-xs text-muted-foreground ml-2">({t.calls} calls)</span>
                      </div>
                    </div>
                  ))}
                  {(!usage?.byCallType?.length) && <p className="text-sm text-muted-foreground">No usage data yet</p>}
                </div>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Cost by Model</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-2">
                {(usage?.byModel || []).map((m: any, i: number) => (
                  <div key={i} className="flex items-center justify-between py-2 border-b last:border-0">
                    <div>
                      <span className="font-medium text-sm">{m.model}</span>
                      <Badge variant="outline" className="ml-2 text-xs">{m.provider}</Badge>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold">${parseFloat(m.totalCost).toFixed(4)}</span>
                      <span className="text-xs text-muted-foreground ml-2">({m.calls} calls, {m.avgLatency}ms)</span>
                    </div>
                  </div>
                ))}
                {(!usage?.byModel?.length) && <p className="text-sm text-muted-foreground">No usage data yet</p>}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="agents" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bot className="h-5 w-5" />
                Agent → Provider Assignments ({Object.keys(agentAssignments || {}).length} configurations)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {Object.entries(agentAssignments || {}).sort((a, b) => a[1].provider.localeCompare(b[1].provider)).map(([key, config]) => (
                  <div key={key} className="flex items-start justify-between py-2 border-b last:border-0">
                    <div>
                      <Badge variant="outline" className="mr-2">{config.provider}</Badge>
                      <span className="text-sm font-mono">{config.model}</span>
                    </div>
                    <div className="flex flex-wrap gap-1 max-w-[50%] justify-end">
                      {config.agents.map(a => (
                        <Badge key={a} variant="secondary" className="text-xs">{a}</Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
          {(usage?.byAgent || []).length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Agent Cost Ranking</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {(usage?.byAgent || []).sort((a: any, b: any) => parseFloat(b.totalCost) - parseFloat(a.totalCost)).map((a: any) => (
                    <div key={a.agentId} className="flex items-center justify-between py-1 border-b last:border-0">
                      <span className="font-medium text-sm">{a.agentId}</span>
                      <div className="text-right">
                        <span className="font-mono">${parseFloat(a.totalCost).toFixed(4)}</span>
                        <span className="text-xs text-muted-foreground ml-2">({a.calls} calls)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="queues" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Request Queues</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {Object.entries(queues || {}).map(([name, q]: [string, any]) => (
                    <div key={name} className="py-2 border-b last:border-0">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{name}</span>
                        <Badge variant={q.active >= q.maxConcurrent ? "destructive" : "outline"}>
                          {q.active}/{q.maxConcurrent} active
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Queued: {q.queued}/{q.maxQueueSize} | Processed: {q.totalProcessed} | Rejected: {q.totalRejected} | Timed Out: {q.totalTimedOut}
                      </div>
                      {q.active > 0 && (
                        <div className="w-full bg-gray-200 rounded-full h-2 mt-2">
                          <div className="bg-blue-500 rounded-full h-2" style={{ width: `${(q.active / q.maxConcurrent) * 100}%` }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">AI Provider Rate Limits</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {Object.entries(data?.rateLimits || {}).map(([name, rl]: [string, any]) => (
                    <div key={name} className="py-2 border-b last:border-0">
                      <div className="flex items-center justify-between">
                        <span className="font-medium uppercase">{name}</span>
                        <span className="text-sm">{rl.tokens}/{rl.maxTokens} tokens</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Requests: {rl.totalRequests} | Throttled: {rl.totalThrottled}
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-2 mt-1">
                        <div className="bg-green-500 rounded-full h-2" style={{ width: `${(rl.tokens / rl.maxTokens) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="cache" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Database className="h-5 w-5" />
                  AI Response Cache
                </CardTitle>
                <Button variant="outline" size="sm" onClick={clearCache}>Clear Cache</Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="text-center p-3 bg-muted rounded-lg">
                  <p className="text-2xl font-bold">{cache?.size || 0}</p>
                  <p className="text-xs text-muted-foreground">Cached Items</p>
                </div>
                <div className="text-center p-3 bg-muted rounded-lg">
                  <p className="text-2xl font-bold">{cache?.hitRate || 0}%</p>
                  <p className="text-xs text-muted-foreground">Hit Rate</p>
                </div>
                <div className="text-center p-3 bg-muted rounded-lg">
                  <p className="text-2xl font-bold text-green-600">{cache?.hits || 0}</p>
                  <p className="text-xs text-muted-foreground">Cache Hits</p>
                </div>
                <div className="text-center p-3 bg-muted rounded-lg">
                  <p className="text-2xl font-bold text-orange-500">{cache?.misses || 0}</p>
                  <p className="text-xs text-muted-foreground">Cache Misses</p>
                </div>
              </div>
              <div>
                <h4 className="font-medium mb-2">Cache TTL Configuration</h4>
                <div className="space-y-1">
                  {Object.entries(cache?.ttlConfig || {}).map(([type, ttl]: [string, any]) => (
                    <div key={type} className="flex items-center justify-between py-1 text-sm">
                      <span>{type}</span>
                      <Badge variant={ttl === 0 ? "destructive" : "outline"}>
                        {ttl === 0 ? "No Cache" : `${Math.round(ttl / 60000)}min`}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
