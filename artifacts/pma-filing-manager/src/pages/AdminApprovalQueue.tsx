import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import {
  Shield, FileText, Clock, CheckCircle, AlertTriangle,
  Building2, Loader2, ChevronDown, ChevronUp, ExternalLink
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Pma, DocumentSubmission } from "@shared/schema";

const DOC_TYPE_LABELS: Record<string, string> = {
  ein_cp575: "EIN / CP 575 Letter",
  form_8832: "Form 8832",
  form_1120: "Form 1120",
  articles: "Articles of Association",
  bylaws: "Bylaws",
  member_contract: "Member Contract",
};

function getDocTypeLabel(type: string) {
  return DOC_TYPE_LABELS[type] || type;
}

function getStatusBadge(status: string) {
  switch (status) {
    case "pending":
      return <Badge variant="secondary" data-testid="badge-status-pending"><Clock className="h-3 w-3 mr-1" />Pending</Badge>;
    case "verified":
      return <Badge variant="outline" className="text-blue-600" data-testid="badge-status-verified"><CheckCircle className="h-3 w-3 mr-1" />Verified</Badge>;
    case "needs_revision":
      return <Badge variant="destructive" data-testid="badge-status-needs-revision"><AlertTriangle className="h-3 w-3 mr-1" />Needs Revision</Badge>;
    case "approved":
      return <Badge variant="outline" className="text-green-600" data-testid="badge-status-approved"><CheckCircle className="h-3 w-3 mr-1" />Approved</Badge>;
    case "rejected":
      return <Badge variant="destructive" data-testid="badge-status-rejected"><AlertTriangle className="h-3 w-3 mr-1" />Rejected</Badge>;
    default:
      return <Badge variant="secondary" data-testid="badge-status-unknown">{status}</Badge>;
  }
}

function SubmissionCard({
  submission,
  pmaName,
}: {
  submission: DocumentSubmission;
  pmaName: string;
}) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [adminNotes, setAdminNotes] = useState(submission.adminNotes || "");
  const [signNowLink, setSignNowLink] = useState(submission.signNowLink || "");

  const verifyMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", `/api/document-submissions/${submission.id}/verify`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-submissions"] });
      toast({ title: "Verification Complete", description: "AI verification has been run." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to run AI verification.", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: { status?: string; adminNotes?: string; signNowLink?: string; reviewedBy?: string }) => {
      return apiRequest("PATCH", `/api/document-submissions/${submission.id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/document-submissions"] });
      toast({ title: "Updated", description: "Submission has been updated." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update submission.", variant: "destructive" });
    },
  });

  const handleApprove = () => {
    updateMutation.mutate({
      status: "approved",
      adminNotes,
      signNowLink,
      reviewedBy: "Admin",
    });
  };

  const handleReject = () => {
    updateMutation.mutate({
      status: "rejected",
      adminNotes,
      signNowLink,
      reviewedBy: "Admin",
    });
  };

  return (
    <Card className="hover-elevate" data-testid={`card-submission-${submission.id}`}>
      <CardContent className="p-6">
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" data-testid={`badge-clinic-${submission.id}`}>
                  <Building2 className="h-3 w-3 mr-1" />
                  {pmaName}
                </Badge>
                <Badge variant="secondary" data-testid={`badge-doctype-${submission.id}`}>
                  <FileText className="h-3 w-3 mr-1" />
                  {getDocTypeLabel(submission.documentType)}
                </Badge>
                {getStatusBadge(submission.status)}
              </div>
              <div className="flex items-center gap-4 text-sm text-muted-foreground flex-wrap">
                <span data-testid={`text-filename-${submission.id}`}>{submission.fileName}</span>
                <span data-testid={`text-submitted-${submission.id}`}>
                  Submitted: {new Date(submission.submittedAt).toLocaleDateString()}
                </span>
                {submission.reviewedBy && (
                  <span data-testid={`text-reviewed-by-${submission.id}`}>
                    Reviewed by: {submission.reviewedBy}
                  </span>
                )}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => verifyMutation.mutate()}
              disabled={verifyMutation.isPending}
              data-testid={`button-verify-${submission.id}`}
            >
              {verifyMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <Shield className="h-4 w-4 mr-1" />
              )}
              Run AI Verification
            </Button>
          </div>

          {submission.fileContent && (
            <div className="text-sm text-muted-foreground bg-muted p-3 rounded-md" data-testid={`text-preview-${submission.id}`}>
              <p className="font-medium mb-1">Document Preview:</p>
              <p className="whitespace-pre-wrap">{submission.fileContent.slice(0, 500)}{submission.fileContent.length > 500 ? "..." : ""}</p>
            </div>
          )}

          {submission.aiVerificationNotes && (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpanded(!expanded)}
                data-testid={`button-toggle-notes-${submission.id}`}
              >
                {expanded ? <ChevronUp className="h-4 w-4 mr-1" /> : <ChevronDown className="h-4 w-4 mr-1" />}
                AI Verification Notes
                {submission.aiVerificationPassed === true && (
                  <Badge variant="outline" className="ml-2 text-green-600">Passed</Badge>
                )}
                {submission.aiVerificationPassed === false && (
                  <Badge variant="destructive" className="ml-2">Failed</Badge>
                )}
              </Button>
              {expanded && (
                <div className="mt-2 p-3 bg-muted rounded-md text-sm" data-testid={`text-ai-notes-${submission.id}`}>
                  <p className="whitespace-pre-wrap">{submission.aiVerificationNotes}</p>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium mb-1 block">Admin Notes</label>
              <Textarea
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Add notes about this submission..."
                className="min-h-[80px]"
                data-testid={`textarea-admin-notes-${submission.id}`}
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">SignNow Link</label>
              <div className="flex items-center gap-2">
                <Input
                  value={signNowLink}
                  onChange={(e) => setSignNowLink(e.target.value)}
                  placeholder="https://signnow.com/..."
                  data-testid={`input-signnow-${submission.id}`}
                />
                {signNowLink && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => window.open(signNowLink, "_blank")}
                    data-testid={`button-open-signnow-${submission.id}`}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              variant="destructive"
              onClick={handleReject}
              disabled={updateMutation.isPending}
              data-testid={`button-reject-${submission.id}`}
            >
              {updateMutation.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              Reject
            </Button>
            <Button
              onClick={handleApprove}
              disabled={updateMutation.isPending}
              data-testid={`button-approve-${submission.id}`}
            >
              {updateMutation.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-1" />}
              Approve
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminApprovalQueue() {
  const { data: submissions = [], isLoading } = useQuery<DocumentSubmission[]>({
    queryKey: ["/api/document-submissions"],
  });

  const { data: pmas = [] } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const getPmaName = (pmaId: number) => {
    const pma = pmas.find((p) => p.id === pmaId);
    return pma?.name || "Unknown Clinic";
  };

  const pendingCount = submissions.filter((s) => s.status === "pending").length;
  const verifiedCount = submissions.filter((s) => s.status === "verified").length;
  const approvedCount = submissions.filter((s) => s.status === "approved").length;
  const needsRevisionCount = submissions.filter((s) => s.status === "needs_revision").length;

  const filterSubmissions = (tab: string) => {
    if (tab === "all") return submissions;
    if (tab === "needs_revision") return submissions.filter((s) => s.status === "needs_revision");
    return submissions.filter((s) => s.status === tab);
  };

  const renderList = (filtered: DocumentSubmission[]) => {
    if (isLoading) {
      return <div className="text-center py-8 text-muted-foreground">Loading submissions...</div>;
    }
    if (filtered.length === 0) {
      return <div className="text-center py-8 text-muted-foreground">No submissions found.</div>;
    }
    return (
      <div className="space-y-4">
        {filtered.map((submission) => (
          <SubmissionCard
            key={submission.id}
            submission={submission}
            pmaName={getPmaName(submission.pmaId)}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="p-6 space-y-6">
      <PageMeta title="Approval Queue" description="Review and approve document submissions from clinics." />
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-page-title">
          <Shield className="h-6 w-6" />
          Document Approval Queue
        </h1>
        <p className="text-muted-foreground">Review and approve document submissions from clinics</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">Total</p>
                <p className="text-2xl font-bold" data-testid="text-stat-total">{submissions.length}</p>
              </div>
              <FileText className="h-8 w-8 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">Pending</p>
                <p className="text-2xl font-bold text-orange-600" data-testid="text-stat-pending">{pendingCount}</p>
              </div>
              <Clock className="h-8 w-8 text-orange-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">AI Verified</p>
                <p className="text-2xl font-bold text-blue-600" data-testid="text-stat-verified">{verifiedCount}</p>
              </div>
              <Shield className="h-8 w-8 text-blue-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">Approved</p>
                <p className="text-2xl font-bold text-green-600" data-testid="text-stat-approved">{approvedCount}</p>
              </div>
              <CheckCircle className="h-8 w-8 text-green-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">Needs Revision</p>
                <p className="text-2xl font-bold text-red-600" data-testid="text-stat-revision">{needsRevisionCount}</p>
              </div>
              <AlertTriangle className="h-8 w-8 text-red-500" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="all">
        <TabsList data-testid="tabs-filter">
          <TabsTrigger value="all" data-testid="tab-all">All</TabsTrigger>
          <TabsTrigger value="pending" data-testid="tab-pending">Pending</TabsTrigger>
          <TabsTrigger value="verified" data-testid="tab-verified">Verified</TabsTrigger>
          <TabsTrigger value="needs_revision" data-testid="tab-needs-revision">Needs Revision</TabsTrigger>
          <TabsTrigger value="approved" data-testid="tab-approved">Approved</TabsTrigger>
        </TabsList>
        <TabsContent value="all">{renderList(filterSubmissions("all"))}</TabsContent>
        <TabsContent value="pending">{renderList(filterSubmissions("pending"))}</TabsContent>
        <TabsContent value="verified">{renderList(filterSubmissions("verified"))}</TabsContent>
        <TabsContent value="needs_revision">{renderList(filterSubmissions("needs_revision"))}</TabsContent>
        <TabsContent value="approved">{renderList(filterSubmissions("approved"))}</TabsContent>
      </Tabs>
    </div>
  );
}
