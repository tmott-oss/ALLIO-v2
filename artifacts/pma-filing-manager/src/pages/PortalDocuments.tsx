import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { getPortalHeaders, hasPortalToken, setPortalToken, readInviteFromUrl, getPortalInvite, setPortalInvite } from "@/lib/portalToken";
import {
  FileText, Download, Printer, Mail, Shield, Loader2, CheckCircle, ArrowLeft, BookmarkPlus
} from "lucide-react";
import { Link } from "wouter";

interface PortalDocsData {
  clinicName: string;
  articles: string | null;
  bylaws: string | null;
  memberContract: string | null;
  networkAgreement: string | null;
  stateAddendum: string | null;
}

function DocumentSection({ title, content, fileName, badge }: {
  title: string;
  content: string;
  fileName: string;
  badge?: string;
}) {
  const handleDownload = () => {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      const escaped = content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      printWindow.document.write(`
        <html><head><title>${title.replace(/</g, '&lt;')}</title>
        <style>body { font-family: Georgia, serif; padding: 40px; line-height: 1.6; white-space: pre-wrap; max-width: 800px; margin: 0 auto; } @media print { body { padding: 20px; } }</style>
        </head><body>${escaped}</body></html>
      `);
      printWindow.document.close();
      printWindow.print();
    }
  };

  return (
    <Card data-testid={`card-document-${fileName}`}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
          {badge && <Badge variant="secondary">{badge}</Badge>}
        </div>
      </CardHeader>
      <CardContent>
        <div className="bg-muted rounded-md p-4 max-h-64 overflow-y-auto whitespace-pre-wrap font-serif text-sm leading-relaxed mb-4">
          {content}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleDownload} data-testid={`button-download-${fileName}`}>
            <Download className="h-4 w-4 mr-1" /> Download
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint} data-testid={`button-print-${fileName}`}>
            <Printer className="h-4 w-4 mr-1" /> Print
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function PortalDocuments() {
  const params = useParams<{ pmaId: string }>();
  const pmaId = params.pmaId;
  const { toast } = useToast();
  const [emailInput, setEmailInput] = useState("");

  useEffect(() => {
    if (!pmaId || hasPortalToken(pmaId)) return;
    const fromUrl = readInviteFromUrl();
    if (fromUrl) setPortalInvite(pmaId, fromUrl);
    const invite = fromUrl || getPortalInvite(pmaId);
    if (!invite) return;
    fetch(`/api/portal/${pmaId}/token?invite=${encodeURIComponent(invite)}`)
      .then(async r => {
        if (r.ok) return r.json();
        if (r.status === 429) {
          toast({
            title: "Too Many Requests",
            description: "Your network has requested portal access too many times in a short window. Please wait a few minutes and refresh.",
            variant: "destructive",
          });
        }
        return null;
      })
      .then(d => { if (d?.token) setPortalToken(pmaId, d.token); })
      .catch(() => {});
  }, [pmaId, toast]);

  const portalHeaders = pmaId ? getPortalHeaders(pmaId) : {};

  const { data, isLoading, error } = useQuery<PortalDocsData>({
    queryKey: ["/api/portal", pmaId, "documents"],
    queryFn: async () => {
      const res = await fetch(`/api/portal/${pmaId}/documents`);
      if (!res.ok) throw new Error("Failed to load documents");
      return res.json();
    },
    enabled: !!pmaId,
  });

  const emailMutation = useMutation({
    mutationFn: async (email?: string) => {
      const res = await fetch(`/api/portal/${pmaId}/email-documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...portalHeaders },
        body: JSON.stringify(email ? { email } : {}),
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const message = err?.error?.message || err?.error || err?.message || "Failed to send";
        const e = new Error(typeof message === "string" ? message : "Failed to send") as Error & { status?: number };
        e.status = res.status;
        throw e;
      }
      return res.json();
    },
    onSuccess: (result) => {
      toast({ title: "Documents Sent", description: result.message });
    },
    onError: (err: any) => {
      if (err?.status === 429) {
        toast({
          title: "Too Many Email Requests",
          description: err?.message || "You've requested too many document emails. Please wait an hour before trying again, or use the download buttons below.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Failed to Send", description: "Please try again or use the download buttons.", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">Documents Not Found</h2>
            <p className="text-muted-foreground mb-4">
              No documents are available for this portal yet. Please complete the filing wizard first.
            </p>
            <Link href={`/portal/${pmaId}`}>
              <Button data-testid="button-back-to-portal">
                <ArrowLeft className="h-4 w-4 mr-1" /> Back to Portal
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const hasAnyDocs = data.articles || data.bylaws || data.memberContract || data.networkAgreement || data.stateAddendum;
  const sanitizedName = data.clinicName.replace(/\s+/g, "_");

  return (
    <div className="min-h-screen bg-background">
      <PageMeta title={`${data.clinicName} Documents`} description={`View and download formation documents for ${data.clinicName}.`} />
      <div className="max-w-4xl mx-auto p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <Link href={`/portal/${pmaId}`}>
              <Button variant="ghost" size="sm" className="mb-2" data-testid="button-back-to-portal">
                <ArrowLeft className="h-4 w-4 mr-1" /> Back to Portal
              </Button>
            </Link>
            <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-documents-title">
              <Shield className="h-6 w-6 text-primary" />
              {data.clinicName} — Documents
            </h1>
            <p className="text-muted-foreground mt-1">
              Your PMA formation documents. Bookmark this page to access them anytime.
            </p>
          </div>
        </div>

        <Card className="mb-6 border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-800">
          <CardContent className="pt-4 pb-4">
            <div className="flex items-start gap-3">
              <BookmarkPlus className="h-5 w-5 text-green-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium text-green-800 dark:text-green-200">
                  Bookmark this page for easy access
                </p>
                <p className="text-sm text-green-700 dark:text-green-300 mt-1">
                  Press <kbd className="px-1.5 py-0.5 bg-white dark:bg-gray-800 rounded border text-xs">Ctrl+D</kbd> (or <kbd className="px-1.5 py-0.5 bg-white dark:bg-gray-800 rounded border text-xs">Cmd+D</kbd> on Mac) to save this page to your bookmarks.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {!hasAnyDocs ? (
          <Card>
            <CardContent className="pt-6 text-center">
              <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h2 className="text-xl font-semibold mb-2">No Documents Generated Yet</h2>
              <p className="text-muted-foreground mb-4">
                Please complete Step 4 (Document Generation) in your portal to generate your formation documents.
              </p>
              <Link href={`/portal/${pmaId}`}>
                <Button data-testid="button-go-to-portal">Go to Filing Portal</Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="mb-6">
              <Card>
                <CardContent className="pt-4 pb-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                    <Mail className="h-5 w-5 text-primary shrink-0" />
                    <div className="flex-1">
                      <p className="font-medium">Email all documents to yourself</p>
                      <div className="flex gap-2 mt-2">
                        <Input
                          type="email"
                          placeholder="your@email.com (optional — uses officer email by default)"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          className="max-w-sm"
                          data-testid="input-email-documents"
                        />
                        <Button
                          onClick={() => emailMutation.mutate(emailInput || undefined)}
                          disabled={emailMutation.isPending}
                          data-testid="button-email-documents"
                        >
                          {emailMutation.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-1" />
                          ) : (
                            <Mail className="h-4 w-4 mr-1" />
                          )}
                          Send
                        </Button>
                      </div>
                    </div>
                    {emailMutation.isSuccess && (
                      <Badge variant="outline" className="text-green-600 border-green-300">
                        <CheckCircle className="h-3 w-3 mr-1" /> Sent
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              {data.articles && (
                <DocumentSection
                  title="Articles of Association"
                  content={data.articles}
                  fileName={`${sanitizedName}_Articles_of_Association`}
                  badge="Formation Document"
                />
              )}
              {data.bylaws && (
                <DocumentSection
                  title="Bylaws"
                  content={data.bylaws}
                  fileName={`${sanitizedName}_Bylaws`}
                  badge="Formation Document"
                />
              )}
              {data.memberContract && (
                <DocumentSection
                  title="Unified Membership Contract (FFPMA-UMC-2.0)"
                  content={data.memberContract}
                  fileName={`${sanitizedName}_Member_Contract`}
                  badge="Fixed Template"
                />
              )}
              {data.networkAgreement && (
                <DocumentSection
                  title="Network Affiliation Agreement (FFPMA-NAA-1.0)"
                  content={data.networkAgreement}
                  fileName={`${sanitizedName}_Network_Agreement`}
                  badge="Network Agreement"
                />
              )}
              {data.stateAddendum && (
                <DocumentSection
                  title="State-Specific Addendum"
                  content={data.stateAddendum}
                  fileName={`${sanitizedName}_State_Addendum`}
                  badge="State Addendum"
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
