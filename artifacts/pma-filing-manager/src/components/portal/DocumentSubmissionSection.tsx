import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { FileText, FileCheck, Upload, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getPortalHeaders } from "@/lib/portalToken";

interface DocSubmission {
  id: number;
  pmaId: number;
  documentType: string;
  fileName: string;
  status: string;
  aiVerificationNotes: string | null;
  aiVerificationPassed: boolean | null;
  submittedAt: string;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  ein_cp575: "EIN / CP 575 Letter",
  form_8832: "Form 8832",
  form_1120: "Form 1120",
  articles: "Articles of Association",
  bylaws: "Bylaws",
  member_contract: "Member Contract",
};

export function DocumentSubmissionSection({ pmaId }: { pmaId: number }) {
  const { toast } = useToast();
  const [selectedType, setSelectedType] = useState("ein_cp575");
  const [pastedContent, setPastedContent] = useState("");
  const [fileName, setFileName] = useState("");

  const { data: submissions = [] } = useQuery<DocSubmission[]>({
    queryKey: ["/api/document-submissions/pma", pmaId],
    queryFn: async ({ queryKey }) => {
      const res = await fetch(queryKey.join("/") as string, {
        headers: getPortalHeaders(pmaId),
        credentials: "include",
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`${res.status}: ${text}`);
      }
      return res.json();
    },
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const body = {
        pmaId,
        documentType: selectedType,
        fileName: fileName || `${DOC_TYPE_LABELS[selectedType]} - Submission`,
        fileContent: pastedContent || null,
      };

      const res = await fetch("/api/document-submissions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getPortalHeaders(pmaId),
        },
        body: JSON.stringify(body),
        credentials: "include",
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`${res.status}: ${text}`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-submissions/pma", pmaId] });
      setPastedContent("");
      setFileName("");
      toast({ title: "Document Submitted", description: "Your document has been submitted for review. Our team will verify it shortly." });
    },
    onError: () => {
      toast({ title: "Submission Failed", description: "Please try again.", variant: "destructive" });
    },
  });

  const statusBadge = (status: string) => {
    switch (status) {
      case "pending": return <Badge variant="secondary" data-testid="badge-status-pending">Pending Review</Badge>;
      case "verified": return <Badge variant="outline" className="text-blue-600 border-blue-300" data-testid="badge-status-verified">AI Verified</Badge>;
      case "needs_revision": return <Badge variant="destructive" data-testid="badge-status-revision">Needs Revision</Badge>;
      case "approved": return <Badge variant="outline" className="text-green-600 border-green-300" data-testid="badge-status-approved">Approved</Badge>;
      case "rejected": return <Badge variant="destructive" data-testid="badge-status-rejected">Rejected</Badge>;
      default: return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Document Type</Label>
            <Select value={selectedType} onValueChange={setSelectedType}>
              <SelectTrigger data-testid="select-submission-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ein_cp575">EIN / CP 575 Letter</SelectItem>
                <SelectItem value="form_8832">Form 8832</SelectItem>
                <SelectItem value="form_1120">Form 1120</SelectItem>
                <SelectItem value="articles">Articles of Association</SelectItem>
                <SelectItem value="bylaws">Bylaws</SelectItem>
                <SelectItem value="member_contract">Member Contract</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Document Name (optional)</Label>
            <Input
              data-testid="input-submission-filename"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="e.g., My Clinic CP 575 Letter"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Paste Document Content</Label>
          <Textarea
            data-testid="input-submission-content"
            value={pastedContent}
            onChange={(e) => setPastedContent(e.target.value)}
            rows={6}
            placeholder="Paste the text content of your document here for AI verification..."
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Paste the content from your IRS document so our AI can verify it meets all requirements
          </p>
        </div>

        <Button
          onClick={() => submitMutation.mutate()}
          disabled={submitMutation.isPending || !pastedContent}
          data-testid="button-submit-document"
          className="gap-2"
        >
          {submitMutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Upload className="w-4 h-4" />
          )}
          Submit for Review
        </Button>
      </div>

      {submissions.length > 0 && (
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Your Submissions</h4>
          {submissions.map((sub) => (
            <div key={sub.id} className="border rounded-lg p-3 space-y-2" data-testid={`submission-card-${sub.id}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{DOC_TYPE_LABELS[sub.documentType] || sub.documentType}</span>
                </div>
                {statusBadge(sub.status)}
              </div>
              <p className="text-xs text-muted-foreground">
                Submitted {new Date(sub.submittedAt).toLocaleDateString()}
              </p>
              {sub.aiVerificationNotes && (
                <div className={`text-xs p-2 rounded ${sub.aiVerificationPassed ? "bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300" : "bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300"}`}>
                  <p className="font-semibold mb-1">
                    {sub.aiVerificationPassed ? "Verification Passed" : "Issues Found"}
                  </p>
                  <p className="whitespace-pre-wrap">{sub.aiVerificationNotes.substring(0, 300)}...</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DocumentSubmissionCard({ pmaId }: { pmaId: number }) {
  return (
    <Card className="mt-6 print:hidden">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileCheck className="w-5 h-5" />
          Submit Paperwork for Review
        </CardTitle>
        <CardDescription>
          Upload your completed IRS documents for AI verification and admin approval
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DocumentSubmissionSection pmaId={pmaId} />
      </CardContent>
    </Card>
  );
}
