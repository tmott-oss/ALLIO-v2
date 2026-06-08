import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Loader2,
  Flag,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";

export type AiArtifactType = "protocol" | "peptide" | "research";

interface ProvenanceCitation {
  title: string;
  url?: string;
}

interface ProvenanceResponse {
  artifactType: AiArtifactType;
  artifactId: string;
  agent: { name: string; version: string; lastUpdatedAt: string | null };
  citations: ProvenanceCitation[];
  review: {
    lastReviewedAt: string | null;
    status: "pass" | "flag" | "pending";
    reviewer?: string | null;
  };
}

interface MemberFlag {
  id: string;
  status: "open" | "in_review" | "resolved" | "dismissed";
  severity: "low" | "normal" | "high";
  message: string;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string | null;
}

interface AiProvenanceProps {
  artifactId: string | number;
  artifactType: AiArtifactType;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

function ReviewBadge({ status }: { status: ProvenanceResponse["review"]["status"] }) {
  if (status === "pass") {
    return (
      <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30">
        <ShieldCheck className="h-3 w-3 mr-1" /> Reviewed
      </Badge>
    );
  }
  if (status === "flag") {
    return (
      <Badge variant="secondary" className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
        <ShieldAlert className="h-3 w-3 mr-1" /> Flagged
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30">
      <Clock className="h-3 w-3 mr-1" /> Pending review
    </Badge>
  );
}

export function AiProvenance({ artifactId, artifactType }: AiProvenanceProps) {
  const id = String(artifactId);
  const [open, setOpen] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagMessage, setFlagMessage] = useState("");
  const [flagSeverity, setFlagSeverity] = useState<"low" | "normal" | "high">("normal");
  const { toast } = useToast();

  const { data, isLoading, isError } = useQuery<ProvenanceResponse>({
    queryKey: [`/api/artifacts/${id}/provenance`, artifactType],
    queryFn: async () => {
      const res = await fetch(
        `/api/artifacts/${encodeURIComponent(id)}/provenance?type=${artifactType}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error(`provenance ${res.status}`);
      return res.json();
    },
    enabled: open,
    staleTime: 60_000,
  });

  const myFlagsKey = [`/api/artifacts/${id}/flags/mine`, artifactType];
  const { data: myFlagsData } = useQuery<{ items: MemberFlag[] }>({
    queryKey: myFlagsKey,
    queryFn: async () => {
      const res = await fetch(
        `/api/artifacts/${encodeURIComponent(id)}/flags/mine?type=${artifactType}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error(`flags ${res.status}`);
      return res.json();
    },
    enabled: open,
    staleTime: 30_000,
  });
  const myFlags = myFlagsData?.items ?? [];

  const flagMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
        `/api/artifacts/${encodeURIComponent(id)}/flags`,
        {
          type: artifactType,
          message: flagMessage.trim(),
          severity: flagSeverity,
        },
      );
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Flag submitted",
        description: "Thanks — your clinic and Trustee have been notified.",
      });
      setFlagMessage("");
      setFlagSeverity("normal");
      setFlagOpen(false);
      void queryClient.invalidateQueries({ queryKey: myFlagsKey });
    },
    onError: (err: any) => {
      toast({
        title: "Couldn't submit flag",
        description: err?.message ?? "Please try again in a moment.",
        variant: "destructive",
      });
    },
  });

  return (
    <div className="mt-6 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/60 dark:bg-slate-900/40">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/60 dark:hover:bg-slate-800/40 rounded-lg"
            data-testid={`ai-provenance-toggle-${artifactType}-${id}`}
          >
            <span className="flex items-center gap-2">
              {open ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
              How this was built
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              AI provenance & sources
            </span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="px-4 pb-4 pt-1 text-sm">
          {isLoading && (
            <div className="flex items-center gap-2 text-slate-500 py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading provenance…
            </div>
          )}
          {isError && (
            <div className="py-3 text-slate-500">
              Provenance unavailable right now.
            </div>
          )}
          {data && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">
                    Generated by
                  </div>
                  <div className="font-medium text-slate-800 dark:text-slate-100">
                    {data.agent.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {data.agent.version} · updated {fmtDate(data.agent.lastUpdatedAt)}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">
                    Trustee review
                  </div>
                  <div className="flex items-center gap-2">
                    <ReviewBadge status={data.review.status} />
                    <span className="text-xs text-slate-500">
                      {data.review.lastReviewedAt
                        ? fmtDate(data.review.lastReviewedAt)
                        : "Not yet reviewed"}
                    </span>
                  </div>
                  {data.review.reviewer && (
                    <div className="text-xs text-slate-500 mt-1">
                      Reviewer: {data.review.reviewer}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">
                  Sources consulted
                </div>
                {data.citations.length === 0 ? (
                  <div className="text-sm text-slate-500">
                    No citations recorded for this artifact.
                  </div>
                ) : (
                  <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">
                    {data.citations.map((c, i) => (
                      <li key={i}>
                        {c.url ? (
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-cyan-700 dark:text-cyan-400 hover:underline"
                          >
                            {c.title}
                          </a>
                        ) : (
                          <span>{c.title}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {myFlags.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs uppercase tracking-wide text-slate-500 mb-2">
                    Your flags on this artifact
                  </div>
                  <ul className="space-y-2">
                    {myFlags.map((f) => {
                      const isResolved = f.status === "resolved";
                      const isDismissed = f.status === "dismissed";
                      const isClosed = isResolved || isDismissed;
                      const badgeClass = isResolved
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                        : isDismissed
                          ? "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
                      const Icon = isResolved
                        ? CheckCircle2
                        : isDismissed
                          ? XCircle
                          : Clock;
                      const label = isResolved
                        ? "Resolved"
                        : isDismissed
                          ? "Dismissed"
                          : f.status === "in_review"
                            ? "In review"
                            : "Open";
                      return (
                        <li
                          key={f.id}
                          className="rounded-md border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-950/40 p-3"
                          data-testid={`ai-provenance-my-flag-${f.id}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant="secondary" className={badgeClass}>
                              <Icon className="h-3 w-3 mr-1" /> {label}
                            </Badge>
                            <span className="text-xs text-slate-500">
                              Raised {fmtDate(f.createdAt)}
                              {isClosed && f.resolvedAt
                                ? ` · Closed ${fmtDate(f.resolvedAt)}`
                                : ""}
                            </span>
                          </div>
                          <div className="mt-2 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                            {f.message}
                          </div>
                          {isClosed && f.resolutionNote && (
                            <div
                              className="mt-2 text-sm rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2"
                              data-testid={`ai-provenance-my-flag-note-${f.id}`}
                            >
                              <div className="text-xs uppercase tracking-wide text-slate-500 mb-1">
                                Trustee note
                              </div>
                              <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-200">
                                {f.resolutionNote}
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                {!flagOpen ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setFlagOpen(true)}
                    data-testid={`ai-provenance-flag-${artifactType}-${id}`}
                  >
                    <Flag className="h-3.5 w-3.5 mr-1.5" /> Flag for review
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor={`flag-severity-${id}`} className="text-xs">
                        Severity
                      </Label>
                      <Select
                        value={flagSeverity}
                        onValueChange={(v) =>
                          setFlagSeverity(v as "low" | "normal" | "high")
                        }
                      >
                        <SelectTrigger
                          id={`flag-severity-${id}`}
                          className="mt-1 h-9 w-full md:w-48"
                          data-testid={`ai-provenance-severity-${artifactType}-${id}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low – minor concern</SelectItem>
                          <SelectItem value="normal">Normal</SelectItem>
                          <SelectItem value="high">High – urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor={`flag-message-${id}`} className="text-xs">
                        What looks wrong?
                      </Label>
                      <Textarea
                        id={`flag-message-${id}`}
                        value={flagMessage}
                        onChange={(e) => setFlagMessage(e.target.value)}
                        placeholder="Describe what you saw and why it concerns you."
                        rows={3}
                        className="mt-1"
                        data-testid={`ai-provenance-message-${artifactType}-${id}`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          flagMessage.trim().length < 3 || flagMutation.isPending
                        }
                        onClick={() => flagMutation.mutate()}
                        data-testid={`ai-provenance-submit-${artifactType}-${id}`}
                      >
                        {flagMutation.isPending ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                            Submitting
                          </>
                        ) : (
                          "Submit flag"
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setFlagOpen(false);
                          setFlagMessage("");
                        }}
                        disabled={flagMutation.isPending}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
