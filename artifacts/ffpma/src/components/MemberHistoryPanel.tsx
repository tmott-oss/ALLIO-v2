import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Upload,
  FileText,
  Loader2,
  ExternalLink,
  Activity,
  FolderOpen,
} from "lucide-react";
import { BloodworkUploadPanel } from "./BloodworkUploadPanel";

interface PatientUpload {
  id: string;
  recordType: string;
  fileName: string;
  fileUrl?: string | null;
  mimeType?: string | null;
  description?: string | null;
  notes?: string | null;
  createdAt: string;
}

interface Props {
  memberId: string;
  memberName?: string;
}

const RECORD_TYPES: { value: string; label: string }[] = [
  { value: "intake_form", label: "Intake Form" },
  { value: "questionnaire", label: "Questionnaire" },
  { value: "consultation_notes", label: "Consultation Notes" },
  { value: "lab_report", label: "Lab Report" },
  { value: "x_ray", label: "X-Ray" },
  { value: "mri", label: "MRI" },
  { value: "ct_scan", label: "CT Scan" },
  { value: "ultrasound", label: "Ultrasound" },
  { value: "skin_analysis", label: "Skin Analysis" },
  { value: "other", label: "Other" },
];

const RECORD_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  RECORD_TYPES.map((r) => [r.value, r.label]),
);

export function MemberHistoryPanel({ memberId, memberName }: Props) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [recordType, setRecordType] = useState<string>("other");
  const [description, setDescription] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const uploadsKey = ["/api/doctor/members", memberId, "uploads"];

  const { data, isLoading } = useQuery<{ success: boolean; uploads: PatientUpload[] }>({
    queryKey: uploadsKey,
    queryFn: async () => {
      const res = await fetch(`/api/doctor/members/${memberId}/uploads`, { credentials: "include" });
      return res.json();
    },
    enabled: !!memberId,
  });

  const uploads = data?.uploads || [];

  const uploadMutation = useMutation({
    mutationFn: async (fd: FormData) => {
      const res = await fetch(`/api/doctor/members/${memberId}/uploads`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Upload failed");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "History Uploaded", description: "The document was saved to this member's history." });
      setSelectedFile(null);
      setDescription("");
      setRecordType("other");
      queryClient.invalidateQueries({ queryKey: uploadsKey });
    },
    onError: (error: Error) => {
      toast({ title: "Upload Failed", description: error.message, variant: "destructive" });
    },
  });

  const handleFile = (file: File) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
    if (!allowed.includes(file.type)) {
      toast({ variant: "destructive", title: "Invalid file type", description: "Upload a PDF or image (JPEG, PNG, WebP, GIF)." });
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast({ variant: "destructive", title: "File too large", description: "Maximum file size is 50MB." });
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = () => {
    if (!selectedFile) return;
    const fd = new FormData();
    fd.append("file", selectedFile);
    fd.append("recordType", recordType);
    if (description) fd.append("description", description);
    uploadMutation.mutate(fd);
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="history">
        <TabsList className="bg-white/5 border border-white/10 p-1 rounded-xl w-full">
          <TabsTrigger value="history" className="flex-1 data-[state=active]:bg-emerald-600 data-[state=active]:text-white rounded-lg text-white/60 text-sm">
            <FolderOpen className="w-3 h-3 mr-1" />
            Existing History {uploads.length > 0 && `(${uploads.length})`}
          </TabsTrigger>
          <TabsTrigger value="bloodwork" className="flex-1 data-[state=active]:bg-cyan-600 data-[state=active]:text-white rounded-lg text-white/60 text-sm">
            <Activity className="w-3 h-3 mr-1" />
            Bloodwork & Labs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="history" className="mt-4 space-y-4">
          <div className="bg-white/5 rounded-xl p-4 border border-white/10 space-y-3">
            <p className="text-sm font-medium text-white/80">Upload Existing History</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-white/70 text-xs mb-1 block">Document Type</Label>
                <Select value={recordType} onValueChange={setRecordType}>
                  <SelectTrigger className="bg-white/5 border-white/10 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RECORD_TYPES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-white/70 text-xs mb-1 block">Description (optional)</Label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Prior clinic intake, 2024"
                  className="bg-white/5 border-white/10 text-white placeholder:text-white/30"
                />
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />

            <div className="flex items-center gap-3">
              {!selectedFile ? (
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  variant="outline"
                  size="sm"
                  className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Choose File
                </Button>
              ) : (
                <>
                  <span className="text-sm text-white/70 truncate max-w-[200px]">{selectedFile.name}</span>
                  <Button
                    onClick={handleSubmit}
                    disabled={uploadMutation.isPending}
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    {uploadMutation.isPending ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Uploading...</>
                    ) : (
                      <><Upload className="w-4 h-4 mr-2" />Upload</>
                    )}
                  </Button>
                  <Button onClick={() => setSelectedFile(null)} variant="ghost" size="sm" className="text-white/40 hover:text-white/70">
                    Cancel
                  </Button>
                </>
              )}
            </div>
            <p className="text-xs text-white/40">PDF or image — max 50MB. Bloodwork/lab PDFs are best uploaded under the Bloodwork &amp; Labs tab for AI analysis.</p>
          </div>

          <div className="space-y-2">
            {isLoading && (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
              </div>
            )}
            {!isLoading && uploads.length === 0 && (
              <div className="text-center py-6 text-white/40">
                <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">No history documents uploaded yet.</p>
              </div>
            )}
            <AnimatePresence>
              {uploads.map((u) => (
                <motion.div
                  key={u.id}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-3 p-3 rounded-lg bg-white/5 border border-white/10"
                >
                  <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{u.fileName}</p>
                    <p className="text-xs text-white/40">{new Date(u.createdAt).toLocaleDateString()}{u.description ? ` • ${u.description}` : ""}</p>
                  </div>
                  <Badge className="bg-white/10 text-white/70 border-white/20 text-[10px]">
                    {RECORD_TYPE_LABELS[u.recordType] || u.recordType}
                  </Badge>
                  {u.fileUrl && (
                    <a href={u.fileUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:text-cyan-300">
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </TabsContent>

        <TabsContent value="bloodwork" className="mt-4">
          <BloodworkUploadPanel memberId={memberId} memberName={memberName} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
