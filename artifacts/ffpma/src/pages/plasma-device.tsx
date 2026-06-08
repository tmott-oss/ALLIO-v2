import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import {
  Zap,
  Radio,
  Activity,
  Shield,
  Clock,
  Play,
  Square,
  Settings,
  Plus,
  Monitor,
  CheckCircle,
  AlertTriangle,
  Waves,
  FileText,
  Star,
  ExternalLink,
  Cpu,
  Bluetooth,
  Volume2,
  BarChart3,
  Users,
  CalendarDays,
} from "lucide-react";

const API_BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

interface PlasmaDevice {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string | null;
  firmwareVersion: string | null;
  connectionType: string;
  status: string;
  clinicId: string | null;
  assignedDoctorId: string | null;
  totalSessionCount: number;
  totalSessionMinutes: number;
  lastCalibrationAt: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

interface PlasmaSession {
  id: string;
  deviceId: string | null;
  memberId: string | null;
  doctorId: string | null;
  protocolId: string | null;
  protocolName: string;
  frequencies: number[];
  waveformType: string;
  durationMinutes: number | null;
  plannedDurationMinutes: number | null;
  sessionStatus: string;
  intensityLevel: number;
  sweepMode: boolean;
  practitionerNotes: string | null;
  memberFeedback: string | null;
  sideEffects: string[] | null;
  outcomeRating: number | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

interface P3V4ProtocolMapping {
  rifeProtocolId: string;
  conditionName: string;
  deviceModel: string;
  frequencySequence: Array<{
    frequencyHz: number;
    durationSeconds: number;
    waveform: string;
    intensity: number;
    restBetweenSeconds: number;
  }>;
  totalDurationMinutes: number;
  sessionNotes: string;
}

interface SessionStats {
  summary: {
    totalSessions: number;
    totalMinutes: number;
    avgDuration: number;
    avgRating: number;
    uniqueMembers: number;
    uniqueProtocols: number;
  };
  recentSessions: PlasmaSession[];
  protocolBreakdown: Array<{ protocolName: string; count: number; avgRating: number }>;
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    connected: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    disconnected: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
    in_session: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    standby: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    error: "bg-red-500/20 text-red-300 border-red-500/30",
    completed: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    scheduled: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    in_progress: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    paused: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    cancelled: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
  };

  return (
    <Badge variant="outline" className={`${colors[status] || colors.disconnected} font-medium`}>
      {status.replace(/_/g, " ").toUpperCase()}
    </Badge>
  );
}

function DeviceCard({ device }: { device: PlasmaDevice }) {
  return (
    <Card className="bg-zinc-900/60 border-zinc-700/50 hover:border-cyan-500/30 transition-all">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-cyan-500/10 rounded-xl border border-cyan-500/20">
              <Zap className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <CardTitle className="text-white text-lg">{device.name}</CardTitle>
              <CardDescription className="text-zinc-400">
                {device.manufacturer} {device.model}
                {device.serialNumber && ` · S/N: ${device.serialNumber}`}
              </CardDescription>
            </div>
          </div>
          <StatusBadge status={device.status} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-3 gap-4 mt-2">
          <div className="text-center p-3 bg-zinc-800/50 rounded-lg">
            <div className="text-2xl font-bold text-white">{device.totalSessionCount}</div>
            <div className="text-xs text-zinc-400 mt-1">Sessions</div>
          </div>
          <div className="text-center p-3 bg-zinc-800/50 rounded-lg">
            <div className="text-2xl font-bold text-white">
              {device.totalSessionMinutes > 60
                ? `${Math.round(device.totalSessionMinutes / 60)}h`
                : `${device.totalSessionMinutes}m`}
            </div>
            <div className="text-xs text-zinc-400 mt-1">Total Time</div>
          </div>
          <div className="text-center p-3 bg-zinc-800/50 rounded-lg">
            <div className="text-2xl font-bold text-white flex items-center justify-center gap-1">
              {device.connectionType === "audio_output" ? <Volume2 className="w-4 h-4" /> : <Bluetooth className="w-4 h-4" />}
            </div>
            <div className="text-xs text-zinc-400 mt-1">{device.connectionType.replace(/_/g, " ")}</div>
          </div>
        </div>
        {device.lastCalibrationAt && (
          <div className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
            <Settings className="w-3 h-3" />
            Last calibrated: {new Date(device.lastCalibrationAt).toLocaleDateString()}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ProtocolCard({
  mapping,
  onStartSession,
}: {
  mapping: P3V4ProtocolMapping;
  onStartSession: (mapping: P3V4ProtocolMapping) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Card className="bg-zinc-900/60 border-zinc-700/50 hover:border-violet-500/30 transition-all">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between">
          <div>
            <CardTitle className="text-white text-base">{mapping.conditionName}</CardTitle>
            <CardDescription className="text-zinc-400 mt-1">
              {mapping.frequencySequence.length} frequencies · {mapping.totalDurationMinutes} min
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10"
            onClick={() => onStartSession(mapping)}
          >
            <Play className="w-3 h-3 mr-1" /> Start
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-1.5 mt-1">
          {mapping.frequencySequence.slice(0, expanded ? undefined : 6).map((step, i) => (
            <Badge key={i} variant="outline" className="bg-zinc-800/60 border-zinc-600/40 text-zinc-300 text-xs">
              {step.frequencyHz >= 1000
                ? `${(step.frequencyHz / 1000).toFixed(1)}kHz`
                : `${step.frequencyHz}Hz`}
            </Badge>
          ))}
          {!expanded && mapping.frequencySequence.length > 6 && (
            <button onClick={() => setExpanded(true)} className="text-xs text-cyan-400 hover:text-cyan-300 px-2">
              +{mapping.frequencySequence.length - 6} more
            </button>
          )}
        </div>
        <a
          href="/pulsedtech-kb?topic=jimmi-pt-master-library"
          title="Source: Jimmi PT Master Library 2025 — click for provenance details"
          className="mt-3 inline-flex items-center gap-1 text-[10px] text-emerald-300/80 hover:text-emerald-200 underline-offset-2 hover:underline"
          data-testid="provenance-link"
        >
          <Shield className="w-3 h-3" />
          <span>Source: Jimmi PT Master Library 2025</span>
        </a>
      </CardContent>
    </Card>
  );
}

function SessionHistoryRow({ session }: { session: PlasmaSession }) {
  return (
    <div className="flex items-center justify-between py-3 px-4 bg-zinc-800/30 rounded-lg">
      <div className="flex items-center gap-3">
        <div className={`p-1.5 rounded-lg ${session.sessionStatus === "completed" ? "bg-emerald-500/10" : "bg-zinc-700/50"}`}>
          {session.sessionStatus === "completed" ? (
            <CheckCircle className="w-4 h-4 text-emerald-400" />
          ) : session.sessionStatus === "in_progress" ? (
            <Activity className="w-4 h-4 text-cyan-400 animate-pulse" />
          ) : (
            <Clock className="w-4 h-4 text-zinc-400" />
          )}
        </div>
        <div>
          <div className="text-sm text-white font-medium">{session.protocolName}</div>
          <div className="text-xs text-zinc-500">
            {session.frequencies.length} frequencies
            {session.durationMinutes ? ` · ${session.durationMinutes} min` : ""}
            {session.startedAt ? ` · ${new Date(session.startedAt).toLocaleDateString()}` : ""}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {session.outcomeRating && (
          <div className="flex items-center gap-1">
            <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            <span className="text-sm text-zinc-300">{session.outcomeRating}/5</span>
          </div>
        )}
        <StatusBadge status={session.sessionStatus} />
      </div>
    </div>
  );
}

export default function PlasmaDevicePage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("overview");
  const [showAddDevice, setShowAddDevice] = useState(false);
  const [showNewSession, setShowNewSession] = useState(false);
  const [selectedProtocol, setSelectedProtocol] = useState<P3V4ProtocolMapping | null>(null);
  const [newDevice, setNewDevice] = useState({ name: "PulsedTech P3V4", serialNumber: "", notes: "" });
  const [sessionForm, setSessionForm] = useState({
    intensity: 50,
    waveform: "square",
    practitionerNotes: "",
  });

  const { data: devices = [] } = useQuery<PlasmaDevice[]>({
    queryKey: ["plasma-devices"],
    queryFn: () => fetch(`${API_BASE}/api/plasma/devices`, { credentials: "include" }).then(r => r.json()),
  });

  const { data: protocolMappings = [] } = useQuery<P3V4ProtocolMapping[]>({
    queryKey: ["plasma-protocol-mappings"],
    queryFn: () => fetch(`${API_BASE}/api/plasma/protocol-mappings`).then(r => r.json()),
  });

  const { data: sessions = [] } = useQuery<PlasmaSession[]>({
    queryKey: ["plasma-sessions"],
    queryFn: () => fetch(`${API_BASE}/api/plasma/sessions?limit=20`, { credentials: "include" }).then(r => r.json()),
  });

  const { data: stats } = useQuery<SessionStats>({
    queryKey: ["plasma-session-stats"],
    queryFn: () => fetch(`${API_BASE}/api/plasma/sessions/stats/summary`, { credentials: "include" }).then(r => r.json()),
  });

  const { data: deviceSpecs } = useQuery({
    queryKey: ["plasma-device-specs"],
    queryFn: () => fetch(`${API_BASE}/api/plasma/device-specs`).then(r => r.json()),
  });

  const addDeviceMutation = useMutation({
    mutationFn: (data: typeof newDevice) =>
      fetch(`${API_BASE}/api/plasma/devices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      }).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["plasma-devices"] });
      setShowAddDevice(false);
      toast({ title: "Device registered", description: "P3V4 plasma device added successfully." });
    },
  });

  const createSessionMutation = useMutation({
    mutationFn: (data: any) =>
      fetch(`${API_BASE}/api/plasma/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      }).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["plasma-sessions", "plasma-session-stats"] });
      setShowNewSession(false);
      setSelectedProtocol(null);
      toast({ title: "Session created", description: "Plasma session scheduled and ready." });
    },
  });

  function handleStartSession(mapping: P3V4ProtocolMapping) {
    setSelectedProtocol(mapping);
    setShowNewSession(true);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-950 via-zinc-900 to-zinc-950 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-gradient-to-br from-cyan-500/20 to-violet-500/20 rounded-2xl border border-cyan-500/20">
              <Zap className="w-8 h-8 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-white tracking-tight">Plasma Device Manager</h1>
              <p className="text-zinc-400 mt-1">PulsedTech P3V4 Integration · Frequency Therapy Sessions</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a
              href="https://www.pulsedtechresearch.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-zinc-300 hover:text-white hover:border-zinc-600 transition-all text-sm"
            >
              <ExternalLink className="w-4 h-4" /> PulsedTech
            </a>
            <Dialog open={showAddDevice} onOpenChange={setShowAddDevice}>
              <DialogTrigger asChild>
                <Button className="bg-cyan-600 hover:bg-cyan-500 text-white">
                  <Plus className="w-4 h-4 mr-2" /> Register Device
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-900 border-zinc-700">
                <DialogHeader>
                  <DialogTitle className="text-white">Register P3V4 Device</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 mt-4">
                  <div>
                    <Label className="text-zinc-300">Device Name</Label>
                    <Input
                      className="bg-zinc-800 border-zinc-700 text-white mt-1"
                      value={newDevice.name}
                      onChange={e => setNewDevice(d => ({ ...d, name: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label className="text-zinc-300">Serial Number</Label>
                    <Input
                      className="bg-zinc-800 border-zinc-700 text-white mt-1"
                      placeholder="Optional"
                      value={newDevice.serialNumber}
                      onChange={e => setNewDevice(d => ({ ...d, serialNumber: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label className="text-zinc-300">Notes</Label>
                    <Textarea
                      className="bg-zinc-800 border-zinc-700 text-white mt-1"
                      placeholder="Clinic location, setup notes..."
                      value={newDevice.notes}
                      onChange={e => setNewDevice(d => ({ ...d, notes: e.target.value }))}
                    />
                  </div>
                  <Button
                    className="w-full bg-cyan-600 hover:bg-cyan-500"
                    onClick={() => addDeviceMutation.mutate(newDevice)}
                    disabled={addDeviceMutation.isPending}
                  >
                    {addDeviceMutation.isPending ? "Registering..." : "Register Device"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="bg-zinc-800/50 border border-zinc-700/50">
            <TabsTrigger value="overview" className="data-[state=active]:bg-cyan-600 data-[state=active]:text-white">
              <Monitor className="w-4 h-4 mr-2" /> Overview
            </TabsTrigger>
            <TabsTrigger value="protocols" className="data-[state=active]:bg-cyan-600 data-[state=active]:text-white">
              <FileText className="w-4 h-4 mr-2" /> Protocols
            </TabsTrigger>
            <TabsTrigger value="sessions" className="data-[state=active]:bg-cyan-600 data-[state=active]:text-white">
              <Activity className="w-4 h-4 mr-2" /> Sessions
            </TabsTrigger>
            <TabsTrigger value="safety" className="data-[state=active]:bg-cyan-600 data-[state=active]:text-white">
              <Shield className="w-4 h-4 mr-2" /> Safety
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6 mt-4">
            {stats?.summary && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="bg-zinc-900/60 border-zinc-700/50">
                  <CardContent className="pt-6 text-center">
                    <BarChart3 className="w-5 h-5 text-cyan-400 mx-auto mb-2" />
                    <div className="text-3xl font-bold text-white">{stats.summary.totalSessions}</div>
                    <div className="text-xs text-zinc-400 mt-1">Total Sessions</div>
                  </CardContent>
                </Card>
                <Card className="bg-zinc-900/60 border-zinc-700/50">
                  <CardContent className="pt-6 text-center">
                    <Clock className="w-5 h-5 text-violet-400 mx-auto mb-2" />
                    <div className="text-3xl font-bold text-white">
                      {stats.summary.totalMinutes > 60
                        ? `${Math.round(stats.summary.totalMinutes / 60)}h`
                        : `${stats.summary.totalMinutes}m`}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">Treatment Time</div>
                  </CardContent>
                </Card>
                <Card className="bg-zinc-900/60 border-zinc-700/50">
                  <CardContent className="pt-6 text-center">
                    <Users className="w-5 h-5 text-emerald-400 mx-auto mb-2" />
                    <div className="text-3xl font-bold text-white">{stats.summary.uniqueMembers}</div>
                    <div className="text-xs text-zinc-400 mt-1">Members Treated</div>
                  </CardContent>
                </Card>
                <Card className="bg-zinc-900/60 border-zinc-700/50">
                  <CardContent className="pt-6 text-center">
                    <Star className="w-5 h-5 text-amber-400 mx-auto mb-2" />
                    <div className="text-3xl font-bold text-white">
                      {Number(stats.summary.avgRating).toFixed(1)}
                    </div>
                    <div className="text-xs text-zinc-400 mt-1">Avg Rating</div>
                  </CardContent>
                </Card>
              </div>
            )}

            <div>
              <h2 className="text-xl font-semibold text-white mb-4 flex items-center gap-2">
                <Cpu className="w-5 h-5 text-cyan-400" /> Registered Devices
              </h2>
              {devices.length === 0 ? (
                <Card className="bg-zinc-900/60 border-zinc-700/50 border-dashed">
                  <CardContent className="py-12 text-center">
                    <Zap className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
                    <p className="text-zinc-400 mb-4">No P3V4 devices registered yet</p>
                    <Button className="bg-cyan-600 hover:bg-cyan-500" onClick={() => setShowAddDevice(true)}>
                      <Plus className="w-4 h-4 mr-2" /> Register Your First Device
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {devices.map(device => (
                    <DeviceCard key={device.id} device={device} />
                  ))}
                </div>
              )}
            </div>

            {stats?.protocolBreakdown && stats.protocolBreakdown.length > 0 && (
              <div>
                <h2 className="text-xl font-semibold text-white mb-4 flex items-center gap-2">
                  <Waves className="w-5 h-5 text-violet-400" /> Most Used Protocols
                </h2>
                <div className="space-y-2">
                  {stats.protocolBreakdown.map((p, i) => (
                    <div key={i} className="flex items-center justify-between py-2 px-4 bg-zinc-800/30 rounded-lg">
                      <span className="text-sm text-white">{p.protocolName}</span>
                      <div className="flex items-center gap-4">
                        <span className="text-xs text-zinc-400">{p.count} sessions</span>
                        <div className="flex items-center gap-1">
                          <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                          <span className="text-xs text-zinc-300">{Number(p.avgRating).toFixed(1)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="protocols" className="space-y-4 mt-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl font-semibold text-white flex items-center gap-2">
                <Radio className="w-5 h-5 text-violet-400" /> P3V4 Protocol Library
              </h2>
              <Badge variant="outline" className="text-zinc-400 border-zinc-600">
                {protocolMappings.length} protocols available
              </Badge>
            </div>
            <p className="text-zinc-400 text-sm mb-4">
              Pre-mapped Rife frequency protocols optimized for the PulsedTech P3V4 plasma generator.
              Each protocol includes frequency sequence, timing, and intensity settings.
            </p>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {protocolMappings.map(mapping => (
                <ProtocolCard
                  key={mapping.rifeProtocolId}
                  mapping={mapping}
                  onStartSession={handleStartSession}
                />
              ))}
            </div>
          </TabsContent>

          <TabsContent value="sessions" className="space-y-4 mt-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl font-semibold text-white flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-cyan-400" /> Session History
              </h2>
            </div>
            {sessions.length === 0 ? (
              <Card className="bg-zinc-900/60 border-zinc-700/50 border-dashed">
                <CardContent className="py-12 text-center">
                  <Activity className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
                  <p className="text-zinc-400">No sessions recorded yet. Start a session from the Protocols tab.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2">
                {sessions.map(session => (
                  <SessionHistoryRow key={session.id} session={session} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="safety" className="space-y-6 mt-4">
            <Card className="bg-zinc-900/60 border-zinc-700/50">
              <CardHeader>
                <CardTitle className="text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-amber-400" /> P3V4 Safety Guidelines
                </CardTitle>
                <CardDescription className="text-zinc-400">
                  Critical safety information for operating the PulsedTech P3V4 plasma device.
                  All practitioners must review before conducting sessions.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {deviceSpecs?.safetyGuidelines && (
                  <div>
                    <h3 className="text-sm font-semibold text-amber-400 uppercase tracking-wider mb-3">Safety Requirements</h3>
                    <div className="space-y-2">
                      {deviceSpecs.safetyGuidelines.map((guideline: string, i: number) => (
                        <div key={i} className="flex items-start gap-3 py-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                          <span className="text-sm text-zinc-300">{guideline}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <Separator className="bg-zinc-700/50" />

                {deviceSpecs?.maintenanceSchedule && (
                  <div>
                    <h3 className="text-sm font-semibold text-cyan-400 uppercase tracking-wider mb-3">Maintenance Schedule</h3>
                    <div className="grid md:grid-cols-2 gap-3">
                      {Object.entries(deviceSpecs.maintenanceSchedule).map(([period, task]) => (
                        <div key={period} className="p-3 bg-zinc-800/50 rounded-lg">
                          <div className="text-xs font-semibold text-cyan-400 uppercase mb-1">{period}</div>
                          <div className="text-sm text-zinc-300">{task as string}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <Separator className="bg-zinc-700/50" />

                {deviceSpecs?.connectionMethods && (
                  <div>
                    <h3 className="text-sm font-semibold text-violet-400 uppercase tracking-wider mb-3">Connection Methods</h3>
                    <div className="space-y-3">
                      {deviceSpecs.connectionMethods.map((method: any, i: number) => (
                        <div key={i} className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-700/30">
                          <div className="flex items-center gap-2 mb-2">
                            {method.type === "audio_output" ? (
                              <Volume2 className="w-4 h-4 text-violet-400" />
                            ) : (
                              <Settings className="w-4 h-4 text-violet-400" />
                            )}
                            <span className="text-sm font-medium text-white">
                              {method.type.replace(/_/g, " ").toUpperCase()}
                            </span>
                          </div>
                          <p className="text-sm text-zinc-400 mb-2">{method.description}</p>
                          <p className="text-xs text-zinc-500 italic">{method.setup}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-4 bg-zinc-800/30 rounded-lg border border-zinc-700/30">
                  <h3 className="text-sm font-semibold text-white mb-2">Device Specifications</h3>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className="text-zinc-400">Manufacturer</div>
                    <div className="text-zinc-200">{deviceSpecs?.manufacturer}</div>
                    <div className="text-zinc-400">Model</div>
                    <div className="text-zinc-200">{deviceSpecs?.model}</div>
                    <div className="text-zinc-400">Type</div>
                    <div className="text-zinc-200">{deviceSpecs?.type}</div>
                    <div className="text-zinc-400">Gas Type</div>
                    <div className="text-zinc-200">{deviceSpecs?.gasType}</div>
                    <div className="text-zinc-400">Frequency Range</div>
                    <div className="text-zinc-200">
                      {deviceSpecs?.frequencyRange?.min} Hz - {((deviceSpecs?.frequencyRange?.max || 0) / 1000000).toFixed(0)} MHz
                    </div>
                    <div className="text-zinc-400">Waveforms</div>
                    <div className="text-zinc-200">{deviceSpecs?.waveforms?.join(", ")}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <Dialog open={showNewSession} onOpenChange={setShowNewSession}>
          <DialogContent className="bg-zinc-900 border-zinc-700 max-w-lg">
            <DialogHeader>
              <DialogTitle className="text-white">
                {selectedProtocol ? `Start Session: ${selectedProtocol.conditionName}` : "New Session"}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              {selectedProtocol && (
                <div className="p-3 bg-zinc-800/50 rounded-lg border border-zinc-700/30">
                  <div className="text-sm text-zinc-300 mb-2">
                    {selectedProtocol.frequencySequence.length} frequencies · {selectedProtocol.totalDurationMinutes} min estimated
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedProtocol.frequencySequence.map((step, i) => (
                      <Badge key={i} variant="outline" className="text-xs bg-zinc-700/30 text-zinc-300 border-zinc-600/40">
                        {step.frequencyHz}Hz
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {devices.length > 0 && (
                <div>
                  <Label className="text-zinc-300">Device</Label>
                  <Select defaultValue={devices[0]?.id}>
                    <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-800 border-zinc-700">
                      {devices.map(d => (
                        <SelectItem key={d.id} value={d.id} className="text-white">
                          {d.name} ({d.model})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div>
                <Label className="text-zinc-300">Intensity: {sessionForm.intensity}%</Label>
                <Slider
                  className="mt-2"
                  min={10}
                  max={100}
                  step={5}
                  value={[sessionForm.intensity]}
                  onValueChange={([v]) => setSessionForm(f => ({ ...f, intensity: v }))}
                />
              </div>

              <div>
                <Label className="text-zinc-300">Waveform</Label>
                <Select value={sessionForm.waveform} onValueChange={v => setSessionForm(f => ({ ...f, waveform: v }))}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    <SelectItem value="square" className="text-white">Square Wave</SelectItem>
                    <SelectItem value="sine" className="text-white">Sine Wave</SelectItem>
                    <SelectItem value="triangle" className="text-white">Triangle Wave</SelectItem>
                    <SelectItem value="sawtooth" className="text-white">Sawtooth Wave</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-zinc-300">Practitioner Notes</Label>
                <Textarea
                  className="bg-zinc-800 border-zinc-700 text-white mt-1"
                  placeholder="Session notes, observations..."
                  value={sessionForm.practitionerNotes}
                  onChange={e => setSessionForm(f => ({ ...f, practitionerNotes: e.target.value }))}
                />
              </div>

              <Button
                className="w-full bg-cyan-600 hover:bg-cyan-500"
                disabled={createSessionMutation.isPending}
                onClick={() => {
                  createSessionMutation.mutate({
                    deviceId: devices[0]?.id,
                    protocolId: selectedProtocol?.rifeProtocolId,
                    protocolName: selectedProtocol?.conditionName || "Custom Session",
                    frequencies: selectedProtocol?.frequencySequence.map(s => s.frequencyHz) || [],
                    waveformType: sessionForm.waveform,
                    plannedDurationMinutes: selectedProtocol?.totalDurationMinutes,
                    intensityLevel: sessionForm.intensity,
                    practitionerNotes: sessionForm.practitionerNotes,
                  });
                }}
              >
                <Play className="w-4 h-4 mr-2" />
                {createSessionMutation.isPending ? "Creating..." : "Create Session"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
