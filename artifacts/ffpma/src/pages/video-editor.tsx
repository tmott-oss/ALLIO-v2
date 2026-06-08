import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Film, Save, Play, Trash2, ChevronUp, ChevronDown, Plus, Loader2,
  Mic, Music, AlertCircle, CheckCircle, X, Pause, ArrowLeft, Type,
} from "lucide-react";

type AssetType = "image" | "video";
type Position = "top" | "center" | "bottom";
type Voice = "female" | "male" | "neutral";

interface SceneOverlay {
  text: string;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  position?: Position;
}

interface Scene {
  id: string;
  name: string;
  narration: string;
  duration: number;
  assetType: AssetType;
  assetPath?: string;
  assetDriveId?: string;
  textOverlay?: SceneOverlay;
  narrationOverridePath?: string;
  narrationVoice?: Voice;
}

interface Manifest {
  version: 1;
  videoId: string;
  title: string;
  templateId?: string;
  voiceStyle?: Voice;
  musicPath?: string;
  musicDriveId?: string;
  resolution?: { width: number; height: number };
  fps?: number;
  scenes: Scene[];
  parentRunId?: string;
  createdAt?: string;
}

interface VideoListItem {
  id: string;
  filename: string;
  title: string;
  hasManifest: boolean;
  size: number;
  createdAt: string;
}

interface DraftEdit {
  id: string;
  title?: string;
  status: string;
  childRunId?: string;
  outputDriveLink?: string;
  renderProgress?: number;
  renderMessage?: string;
  updatedAt: string;
}

interface MusicTrack { id: string; name: string; webContentLink?: string }

function uid() { return `scene-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`; }

export default function VideoEditorPage() {
  const params = useParams<{ videoId?: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(params.videoId ?? null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [renderStatus, setRenderStatus] = useState<{ status: string; progress: number; message: string; driveLink?: string } | null>(null);

  // Lists
  const videosQuery = useQuery<{ videos: VideoListItem[] }>({
    queryKey: ["/api/video-editor/videos"],
    queryFn: async () => (await (await apiRequest("GET", "/api/video-editor/videos")).json()),
    staleTime: 30_000,
  });

  const musicQuery = useQuery<{ music: MusicTrack[] }>({
    queryKey: ["/api/video-editor/music"],
    queryFn: async () => (await (await apiRequest("GET", "/api/video-editor/music")).json()),
    staleTime: 5 * 60_000,
  });

  const driveStructureQuery = useQuery<any>({
    queryKey: ["/api/drive/structure"],
    queryFn: async () => (await (await apiRequest("GET", "/api/drive/structure")).json()),
    staleTime: 60_000,
  });

  const videoQuery = useQuery<{ id: string; streamUrl: string; manifest: Manifest | null; hasManifest: boolean }>({
    enabled: !!selectedVideoId,
    queryKey: ["/api/video-editor/video", selectedVideoId],
    queryFn: async () => (await (await apiRequest("GET", `/api/video-editor/video/${selectedVideoId}`)).json()),
  });

  const draftsQuery = useQuery<{ edits: DraftEdit[] }>({
    enabled: !!selectedVideoId,
    queryKey: ["/api/video-editor/drafts", selectedVideoId],
    queryFn: async () => (await (await apiRequest("GET", `/api/video-editor/drafts?parentVideoId=${selectedVideoId}`)).json()),
  });

  useEffect(() => {
    if (videoQuery.data?.manifest) {
      setManifest(videoQuery.data.manifest);
      setActiveSceneId(videoQuery.data.manifest.scenes[0]?.id ?? null);
      setEditId(null);
    } else if (videoQuery.data && !videoQuery.data.hasManifest) {
      setManifest(null);
    }
  }, [videoQuery.data]);

  useEffect(() => {
    return () => { if (eventSourceRef.current) eventSourceRef.current.close(); };
  }, []);

  const activeScene = manifest?.scenes.find(s => s.id === activeSceneId) ?? null;

  const allImages = useMemo(() => {
    const pixel = driveStructureQuery.data?.subfolders?.find((f: any) => f.name === "PIXEL - Design Assets");
    return (pixel?.files ?? []).filter((f: any) => f.mimeType?.startsWith("image/"));
  }, [driveStructureQuery.data]);

  const allVideos = useMemo(() => {
    const prism = driveStructureQuery.data?.subfolders?.find((f: any) => f.name === "PRISM - Videos");
    return (prism?.files ?? []).filter((f: any) => f.mimeType?.startsWith("video/"));
  }, [driveStructureQuery.data]);

  function updateScene(id: string, patch: Partial<Scene>) {
    setManifest(m => m ? { ...m, scenes: m.scenes.map(s => s.id === id ? { ...s, ...patch } : s) } : m);
  }

  function moveScene(id: string, dir: -1 | 1) {
    setManifest(m => {
      if (!m) return m;
      const idx = m.scenes.findIndex(s => s.id === id);
      if (idx < 0) return m;
      const next = idx + dir;
      if (next < 0 || next >= m.scenes.length) return m;
      const scenes = [...m.scenes];
      [scenes[idx], scenes[next]] = [scenes[next], scenes[idx]];
      return { ...m, scenes };
    });
  }

  function addScene() {
    setManifest(m => {
      if (!m) return m;
      const newScene: Scene = {
        id: uid(),
        name: `Scene ${m.scenes.length + 1}`,
        narration: "",
        duration: 5,
        assetType: "image",
      };
      const next = { ...m, scenes: [...m.scenes, newScene] };
      setActiveSceneId(newScene.id);
      return next;
    });
  }

  function deleteScene(id: string) {
    setManifest(m => {
      if (!m) return m;
      const scenes = m.scenes.filter(s => s.id !== id);
      if (scenes.length === 0) {
        toast({ title: "Cannot remove last scene", variant: "destructive" });
        return m;
      }
      if (activeSceneId === id) setActiveSceneId(scenes[0].id);
      return { ...m, scenes };
    });
  }

  const materializeMutation = useMutation({
    mutationFn: async ({ driveId, ext }: { driveId: string; ext: string }) =>
      (await (await apiRequest("POST", "/api/video-editor/materialize-drive", { driveId, ext })).json()) as { localPath: string },
  });

  async function swapAsset(scene: Scene, file: any, assetType: AssetType) {
    const ext = "." + (file.name.split(".").pop() || (assetType === "video" ? "mp4" : "png"));
    try {
      const { localPath } = await materializeMutation.mutateAsync({ driveId: file.id, ext });
      updateScene(scene.id, { assetType, assetPath: localPath, assetDriveId: file.id });
      toast({ title: "Asset swapped", description: file.name });
    } catch (e: any) {
      toast({ title: "Swap failed", description: e.message, variant: "destructive" });
    }
  }

  const ttsMutation = useMutation({
    mutationFn: async ({ text, voice }: { text: string; voice: Voice }) =>
      (await (await apiRequest("POST", "/api/video-editor/tts", { text, voice })).json()) as { localPath: string },
  });

  async function regenerateNarration(scene: Scene) {
    if (!scene.narration.trim()) {
      toast({ title: "Narration text is empty", variant: "destructive" });
      return;
    }
    try {
      const voice = (scene.narrationVoice ?? manifest?.voiceStyle ?? "neutral") as Voice;
      const { localPath } = await ttsMutation.mutateAsync({ text: scene.narration, voice });
      updateScene(scene.id, { narrationOverridePath: localPath, narrationVoice: voice });
      toast({ title: "Narration regenerated" });
    } catch (e: any) {
      toast({ title: "TTS failed", description: e.message, variant: "destructive" });
    }
  }

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!manifest || !selectedVideoId) throw new Error("No manifest");
      const body = {
        id: editId ?? undefined,
        parentVideoId: selectedVideoId,
        title: manifest.title,
        manifestSnapshot: videoQuery.data?.manifest ?? undefined,
        draftState: manifest,
      };
      const res = await (await apiRequest("POST", "/api/video-editor/drafts", body)).json();
      return res as { edit: { id: string } };
    },
    onSuccess: (d) => {
      setEditId(d.edit.id);
      qc.invalidateQueries({ queryKey: ["/api/video-editor/drafts", selectedVideoId] });
      toast({ title: "Draft saved" });
    },
    onError: (e: any) => toast({ title: "Save failed", description: e.message, variant: "destructive" }),
  });

  function startProgressStream(jid: string) {
    if (eventSourceRef.current) eventSourceRef.current.close();
    const es = new EventSource(`/api/video-editor/render/${jid}/progress`);
    eventSourceRef.current = es;
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        setRenderStatus({
          status: data.status,
          progress: data.progress,
          message: data.message,
          driveLink: data.driveLink,
        });
        if (data.status === "complete" || data.status === "failed" || data.status === "cancelled") {
          es.close();
          eventSourceRef.current = null;
          qc.invalidateQueries({ queryKey: ["/api/video-editor/videos"] });
          qc.invalidateQueries({ queryKey: ["/api/video-editor/drafts", selectedVideoId] });
        }
      } catch {}
    };
    es.onerror = () => { es.close(); eventSourceRef.current = null; };
  }

  const renderMutation = useMutation({
    mutationFn: async () => {
      if (!manifest) throw new Error("No manifest");
      let currentEditId = editId;
      if (!currentEditId) {
        const saved = await saveDraftMutation.mutateAsync();
        currentEditId = saved.edit.id;
      }
      const res = await (await apiRequest("POST", "/api/video-editor/render", {
        editId: currentEditId,
        manifest,
        uploadToDrive: true,
      })).json();
      return res as { jobId: string };
    },
    onSuccess: (d) => {
      setJobId(d.jobId);
      setRenderStatus({ status: "queued", progress: 0, message: "Starting render..." });
      startProgressStream(d.jobId);
    },
    onError: (e: any) => toast({ title: "Render failed", description: e.message, variant: "destructive" }),
  });

  async function cancelRender() {
    if (!jobId) return;
    await apiRequest("POST", `/api/video-editor/render/${jobId}/cancel`, {});
    toast({ title: "Cancellation requested" });
  }

  function selectVideo(id: string) {
    setSelectedVideoId(id);
    setLocation(`/video-editor/${encodeURIComponent(id)}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <div className="container mx-auto p-6 space-y-6">
        <div className="flex items-center gap-3">
          <Link href="/marketing-studio">
            <Button variant="ghost" size="sm"><ArrowLeft className="w-4 h-4 mr-2" />Marketing Studio</Button>
          </Link>
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2"><Film className="w-7 h-7 text-cyan-400" /> Video Editor</h1>
            <p className="text-slate-400 text-sm">Edit PRISM renders — captions, scenes, narration, music. Save as a new Drive file.</p>
          </div>
        </div>

        {!selectedVideoId ? (
          <Card className="bg-slate-900/50 border-slate-700">
            <CardHeader>
              <CardTitle>Select a video to edit</CardTitle>
              <CardDescription>Rendered videos from PRISM appear here. Videos without a scene manifest can't be edited.</CardDescription>
            </CardHeader>
            <CardContent>
              {videosQuery.isLoading ? (
                <div className="flex items-center gap-2 text-slate-400"><Loader2 className="w-4 h-4 animate-spin" />Loading…</div>
              ) : (videosQuery.data?.videos ?? []).length === 0 ? (
                <div className="text-slate-500 text-sm">No rendered videos found. Produce one from the Marketing Studio first.</div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {videosQuery.data!.videos.map(v => (
                    <Card key={v.id} className="bg-slate-800/50 border-slate-700 hover:border-cyan-500/50 transition cursor-pointer"
                      onClick={() => v.hasManifest && selectVideo(v.id)}
                      data-testid={`video-card-${v.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-2">
                          <Film className="w-5 h-5 text-cyan-400" />
                          {v.hasManifest ? (
                            <Badge className="bg-green-500/20 text-green-400 border-green-500/30 text-xs">Editable</Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs border-amber-500/40 text-amber-400">No manifest</Badge>
                          )}
                        </div>
                        <p className="text-sm font-medium truncate">{v.title}</p>
                        <p className="text-xs text-slate-500 truncate">{v.filename}</p>
                        <p className="text-xs text-slate-600 mt-2">{(v.size / 1024 / 1024).toFixed(1)} MB · {new Date(v.createdAt).toLocaleString()}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : !videoQuery.data?.hasManifest ? (
          <Card className="bg-amber-500/10 border-amber-500/30">
            <CardContent className="p-6 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-400 mt-0.5" />
              <div>
                <p className="font-medium text-amber-200">This video has no scene manifest</p>
                <p className="text-sm text-amber-300/80 mt-1">Only videos produced after the editor was installed can be edited. Re-render it from the Marketing Studio to create an editable copy.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => { setSelectedVideoId(null); setLocation("/video-editor"); }}>Pick a different video</Button>
              </div>
            </CardContent>
          </Card>
        ) : !manifest ? (
          <div className="flex items-center gap-2 text-slate-400"><Loader2 className="w-4 h-4 animate-spin" />Loading manifest…</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Timeline */}
            <Card className="lg:col-span-3 bg-slate-900/50 border-slate-700">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center justify-between">
                  Timeline
                  <Button size="sm" variant="ghost" onClick={addScene} data-testid="button-add-scene"><Plus className="w-4 h-4" /></Button>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-2">
                <ScrollArea className="h-[60vh]">
                  <div className="space-y-2">
                    {manifest.scenes.map((s, i) => (
                      <div
                        key={s.id}
                        onClick={() => setActiveSceneId(s.id)}
                        data-testid={`timeline-scene-${s.id}`}
                        className={`p-3 rounded border cursor-pointer transition ${activeSceneId === s.id ? "border-cyan-500 bg-cyan-500/10" : "border-slate-700 bg-slate-800/40 hover:border-slate-600"}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs text-slate-500">#{i + 1}</span>
                          <div className="flex">
                            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); moveScene(s.id, -1); }}><ChevronUp className="w-3 h-3" /></Button>
                            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); moveScene(s.id, 1); }}><ChevronDown className="w-3 h-3" /></Button>
                            <Button size="icon" variant="ghost" className="h-6 w-6 text-red-400" onClick={(e) => { e.stopPropagation(); deleteScene(s.id); }}><Trash2 className="w-3 h-3" /></Button>
                          </div>
                        </div>
                        <p className="text-sm font-medium truncate">{s.name}</p>
                        <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                          <Badge variant="outline" className="text-[10px] px-1 py-0">{s.assetType}</Badge>
                          <span>{s.duration}s</span>
                          {s.textOverlay?.text && <Type className="w-3 h-3 text-cyan-400" />}
                          {s.narrationOverridePath && <Mic className="w-3 h-3 text-purple-400" />}
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>

            {/* Preview */}
            <Card className="lg:col-span-6 bg-slate-900/50 border-slate-700">
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-base truncate">{manifest.title}</CardTitle>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => saveDraftMutation.mutate()} disabled={saveDraftMutation.isPending} data-testid="button-save-draft">
                    {saveDraftMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                    Save draft
                  </Button>
                  <Button size="sm" className="bg-cyan-600 hover:bg-cyan-700" onClick={() => renderMutation.mutate()} disabled={renderMutation.isPending || renderStatus?.status === "running" || renderStatus?.status === "queued"} data-testid="button-render">
                    {renderMutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Play className="w-4 h-4 mr-2" />}
                    Render new version
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="aspect-video bg-black rounded overflow-hidden">
                  {videoQuery.data?.streamUrl && (
                    <video ref={videoRef} src={videoQuery.data.streamUrl} controls className="w-full h-full" data-testid="video-preview" />
                  )}
                </div>
                {renderStatus && (
                  <div className="p-3 bg-slate-800/60 rounded border border-slate-700 space-y-2" data-testid="render-status">
                    <div className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        {renderStatus.status === "complete" ? <CheckCircle className="w-4 h-4 text-green-400" /> :
                          renderStatus.status === "failed" ? <X className="w-4 h-4 text-red-400" /> :
                          renderStatus.status === "cancelled" ? <Pause className="w-4 h-4 text-amber-400" /> :
                          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />}
                        <span className="capitalize">{renderStatus.status}</span>
                      </div>
                      {(renderStatus.status === "queued" || renderStatus.status === "running") && (
                        <Button size="sm" variant="ghost" onClick={cancelRender} data-testid="button-cancel-render">Cancel</Button>
                      )}
                    </div>
                    <Progress value={renderStatus.progress} className="h-2" />
                    <p className="text-xs text-slate-400">{renderStatus.message}</p>
                    {renderStatus.driveLink && (
                      <a href={renderStatus.driveLink} target="_blank" rel="noreferrer" className="text-xs text-cyan-400 hover:text-cyan-300">Open in Google Drive →</a>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Inspector */}
            <Card className="lg:col-span-3 bg-slate-900/50 border-slate-700">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{activeScene ? `Scene · ${activeScene.name}` : "Inspector"}</CardTitle>
              </CardHeader>
              <CardContent>
                {!activeScene ? (
                  <p className="text-slate-500 text-sm">Select a scene to edit it.</p>
                ) : (
                  <ScrollArea className="h-[60vh] pr-2">
                    <div className="space-y-4">
                      <div>
                        <Label className="text-xs">Scene name</Label>
                        <Input value={activeScene.name} onChange={(e) => updateScene(activeScene.id, { name: e.target.value })} className="bg-slate-800 border-slate-700" data-testid="input-scene-name" />
                      </div>
                      <div>
                        <Label className="text-xs">Duration (sec)</Label>
                        <Input type="number" min={0.5} max={120} step={0.5} value={activeScene.duration} onChange={(e) => updateScene(activeScene.id, { duration: parseFloat(e.target.value) || 1 })} className="bg-slate-800 border-slate-700" data-testid="input-scene-duration" />
                      </div>

                      <Separator className="bg-slate-800" />
                      <div>
                        <Label className="text-xs flex items-center gap-1"><Type className="w-3 h-3" /> On-screen text</Label>
                        <Textarea
                          placeholder="Caption / overlay text"
                          value={activeScene.textOverlay?.text ?? ""}
                          onChange={(e) => updateScene(activeScene.id, { textOverlay: { ...(activeScene.textOverlay ?? {}), text: e.target.value } })}
                          className="bg-slate-800 border-slate-700 min-h-[60px]"
                          data-testid="textarea-overlay"
                        />
                        <div className="grid grid-cols-3 gap-2 mt-2">
                          <div>
                            <Label className="text-[10px]">Size</Label>
                            <Input type="number" min={12} max={200} value={activeScene.textOverlay?.fontSize ?? 56} onChange={(e) => updateScene(activeScene.id, { textOverlay: { ...(activeScene.textOverlay ?? { text: "" }), fontSize: parseInt(e.target.value) || 56 } })} className="bg-slate-800 border-slate-700 h-8 text-xs" />
                          </div>
                          <div>
                            <Label className="text-[10px]">Color</Label>
                            <Input value={activeScene.textOverlay?.color ?? "white"} onChange={(e) => updateScene(activeScene.id, { textOverlay: { ...(activeScene.textOverlay ?? { text: "" }), color: e.target.value } })} className="bg-slate-800 border-slate-700 h-8 text-xs" />
                          </div>
                          <div>
                            <Label className="text-[10px]">Pos</Label>
                            <Select value={activeScene.textOverlay?.position ?? "bottom"} onValueChange={(v) => updateScene(activeScene.id, { textOverlay: { ...(activeScene.textOverlay ?? { text: "" }), position: v as Position } })}>
                              <SelectTrigger className="bg-slate-800 border-slate-700 h-8 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="top">Top</SelectItem><SelectItem value="center">Center</SelectItem><SelectItem value="bottom">Bottom</SelectItem></SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>

                      <Separator className="bg-slate-800" />
                      <div>
                        <Label className="text-xs flex items-center gap-1"><Mic className="w-3 h-3" /> Narration</Label>
                        <Textarea value={activeScene.narration} onChange={(e) => updateScene(activeScene.id, { narration: e.target.value, narrationOverridePath: undefined })} className="bg-slate-800 border-slate-700 min-h-[80px]" data-testid="textarea-narration" />
                        <div className="flex gap-2 mt-2">
                          <Select value={activeScene.narrationVoice ?? manifest.voiceStyle ?? "neutral"} onValueChange={(v) => updateScene(activeScene.id, { narrationVoice: v as Voice })}>
                            <SelectTrigger className="bg-slate-800 border-slate-700 h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
                            <SelectContent><SelectItem value="female">Female</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="neutral">Neutral</SelectItem></SelectContent>
                          </Select>
                          <Button size="sm" variant="outline" onClick={() => regenerateNarration(activeScene)} disabled={ttsMutation.isPending} data-testid="button-regen-narration">
                            {ttsMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Regenerate"}
                          </Button>
                        </div>
                        {activeScene.narrationOverridePath && <p className="text-[10px] text-purple-300 mt-1">Custom narration loaded ✓</p>}
                      </div>

                      <Separator className="bg-slate-800" />
                      <div>
                        <Label className="text-xs">Swap asset</Label>
                        <div className="grid grid-cols-2 gap-2">
                          <Select onValueChange={(v) => { const f = allImages.find((x: any) => x.id === v); if (f) swapAsset(activeScene, f, "image"); }}>
                            <SelectTrigger className="bg-slate-800 border-slate-700 h-8 text-xs"><SelectValue placeholder="Image…" /></SelectTrigger>
                            <SelectContent className="max-h-72">
                              {allImages.slice(0, 50).map((f: any) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <Select onValueChange={(v) => { const f = allVideos.find((x: any) => x.id === v); if (f) swapAsset(activeScene, f, "video"); }}>
                            <SelectTrigger className="bg-slate-800 border-slate-700 h-8 text-xs"><SelectValue placeholder="Video…" /></SelectTrigger>
                            <SelectContent className="max-h-72">
                              {allVideos.slice(0, 50).map((f: any) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        {activeScene.assetDriveId && <p className="text-[10px] text-cyan-300 mt-1">Asset swapped ✓</p>}
                        {materializeMutation.isPending && <p className="text-[10px] text-slate-400 mt-1">Downloading asset…</p>}
                      </div>
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            {/* Global / Versions */}
            <Card className="lg:col-span-12 bg-slate-900/50 border-slate-700">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2"><Music className="w-4 h-4" /> Global &amp; Versions</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs">Title</Label>
                  <Input value={manifest.title} onChange={(e) => setManifest(m => m ? { ...m, title: e.target.value } : m)} className="bg-slate-800 border-slate-700" data-testid="input-title" />
                </div>
                <div>
                  <Label className="text-xs">Background music</Label>
                  <Select
                    value={manifest.musicDriveId ?? "none"}
                    onValueChange={async (v) => {
                      if (v === "none") { setManifest(m => m ? { ...m, musicPath: undefined, musicDriveId: undefined } : m); return; }
                      const track = (musicQuery.data?.music ?? []).find(t => t.id === v);
                      if (!track) return;
                      try {
                        const ext = "." + (track.name.split(".").pop() || "mp3");
                        const { localPath } = await materializeMutation.mutateAsync({ driveId: track.id, ext });
                        setManifest(m => m ? { ...m, musicPath: localPath, musicDriveId: track.id } : m);
                      } catch (e: any) {
                        toast({ title: "Music swap failed", description: e.message, variant: "destructive" });
                      }
                    }}
                  >
                    <SelectTrigger className="bg-slate-800 border-slate-700"><SelectValue placeholder="Select music…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No music</SelectItem>
                      {(musicQuery.data?.music ?? []).map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Default voice</Label>
                  <Select value={manifest.voiceStyle ?? "neutral"} onValueChange={(v) => setManifest(m => m ? { ...m, voiceStyle: v as Voice } : m)}>
                    <SelectTrigger className="bg-slate-800 border-slate-700"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="female">Female</SelectItem><SelectItem value="male">Male</SelectItem><SelectItem value="neutral">Neutral</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="md:col-span-3">
                  <Label className="text-xs mb-2 block">Version history (drafts &amp; renders for this video)</Label>
                  {draftsQuery.isLoading ? (
                    <p className="text-xs text-slate-500">Loading…</p>
                  ) : (draftsQuery.data?.edits ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">No prior drafts.</p>
                  ) : (
                    <div className="space-y-1">
                      {draftsQuery.data!.edits.map(e => (
                        <div key={e.id} className="flex items-center gap-2 text-xs p-2 rounded bg-slate-800/40 border border-slate-800">
                          <Badge variant="outline" className="text-[10px]">{e.status}</Badge>
                          <span className="flex-1 truncate">{e.title ?? "(untitled)"}</span>
                          <span className="text-slate-500">{new Date(e.updatedAt).toLocaleString()}</span>
                          {e.outputDriveLink && <a href={e.outputDriveLink} target="_blank" rel="noreferrer" className="text-cyan-400">Drive →</a>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
