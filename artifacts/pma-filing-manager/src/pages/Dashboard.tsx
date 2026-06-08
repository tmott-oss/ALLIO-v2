import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { useState } from "react";
import { PageMeta } from "@/components/PageMeta";
import { Building2, FileText, CheckCircle2, Clock, AlertCircle, Plus, ArrowRight, Copy, ExternalLink, ClipboardCheck, ShieldCheck, ShieldX, CheckCircle, XCircle, PenLine, Check, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Pma } from "@shared/schema";

function getStatusBadge(status: string) {
  switch (status) {
    case "active":
      return <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20">Active</Badge>;
    case "pending":
      return <Badge className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20">Pending</Badge>;
    case "draft":
      return <Badge className="bg-muted text-muted-foreground">Draft</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

function getFilingProgress(pma: Pma): number {
  let steps = 0;
  if (pma.articlesOfAssociation) steps++;
  if (pma.bylaws) steps++;
  if (pma.ein) steps++;
  if (pma.form8832Filed) steps++;
  if (pma.form1120Filed) steps++;
  return (steps / 5) * 100;
}

function PmaCard({ pma, childCount }: { pma: Pma; childCount: number }) {
  const progress = getFilingProgress(pma);

  return (
    <Card className="hover-elevate transition-all">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Building2 className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">{pma.name}</CardTitle>
              <CardDescription className="text-sm">{pma.state}{pma.city ? `, ${pma.city}` : ""}</CardDescription>
            </div>
          </div>
          {getStatusBadge(pma.status)}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Filing Progress</span>
            <span className="font-medium">{Math.round(progress)}%</span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="flex items-center gap-2 text-muted-foreground">
            <FileText className="h-4 w-4" />
            <span>EIN: {pma.ein || "Not filed"}</span>
          </div>
          {childCount > 0 && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Building2 className="h-4 w-4" />
              <span>{childCount} Divisions</span>
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <Link href={`/pma/${pma.id}`} className="flex-1">
            <Button variant="outline" className="w-full gap-2" data-testid={`button-view-pma-${pma.id}`}>
              View Details
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function StatsCard({ title, value, icon: Icon, description }: { title: string; value: string | number; icon: React.ElementType; description: string }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        <p className="text-xs text-muted-foreground mt-1">{description}</p>
      </CardContent>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-3 w-32 mt-2" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3].map((i) => (
          <Card key={i}>
            <CardHeader>
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-9 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function getPortalStep(pma: Pma): number | null {
  if (!pma.portalFormData) return null;
  const data = pma.portalFormData as Record<string, unknown>;
  const step = data._currentStep;
  if (typeof step === 'number') return step;
  if (typeof step === 'string') return parseInt(step, 10) || null;
  return 1;
}

function getFilingStage(pma: Pma): { stage: string; color: string } {
  if (pma.form1120Filed) return { stage: "Fully Compliant", color: "text-green-600" };
  if (pma.form8832Filed) return { stage: "Form 1120 Pending", color: "text-blue-600" };
  if (pma.ein) return { stage: "Form 8832 Pending", color: "text-yellow-600" };
  if (pma.articlesOfAssociation || pma.bylaws) return { stage: "EIN Application Pending", color: "text-orange-600" };
  const portalStep = getPortalStep(pma);
  const totalSteps = (pma as any).isExistingPma ? 3 : 5;
  if (portalStep !== null) return { stage: `In Progress (Step ${portalStep} of ${totalSteps})`, color: "text-purple-600" };
  return { stage: "Not Started", color: "text-muted-foreground" };
}

function ComplianceTable({ pmas, divisions }: { pmas: Pma[]; divisions: Pma[] }) {
  const { toast } = useToast();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");

  const renameMutation = useMutation({
    mutationFn: async ({ id, name }: { id: number; name: string }) => {
      return apiRequest("PATCH", `/api/admin/rename-pma/${id}`, { name });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal/clinics"] });
      setEditingId(null);
      toast({
        title: "PMA Renamed",
        description: "The clinic PMA name has been updated.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to rename PMA",
        variant: "destructive",
      });
    },
  });

  const startEditing = (pma: Pma) => {
    setEditingId(pma.id);
    setEditName(pma.name);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditName("");
  };

  const saveEditing = () => {
    if (editingId && editName.trim()) {
      renameMutation.mutate({ id: editingId, name: editName.trim() });
    }
  };

  const approveMutation = useMutation({
    mutationFn: async (pmaId: number) => {
      return apiRequest("POST", "/api/admin/approve-filing", { 
        pmaId, 
        approvedBy: "Michael Blake, Trustee" 
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      toast({
        title: "Filing Approved",
        description: "Clinic filing has been approved by admin.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to approve filing",
        variant: "destructive",
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (pmaId: number) => {
      return apiRequest("POST", "/api/admin/revoke-approval", { pmaId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      toast({
        title: "Approval Revoked",
        description: "Clinic filing approval has been revoked.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to revoke approval",
        variant: "destructive",
      });
    },
  });

  const copyPortalLink = async (pmaId: number, pmaName: string) => {
    let invite: string | undefined;
    try {
      const r = await fetch(`/api/admin/pmas/${pmaId}/portal-link`, { credentials: "include" });
      if (r.ok) {
        const data = await r.json();
        invite = data?.invite;
      }
    } catch {}
    const url = invite
      ? `${window.location.origin}/portal/${pmaId}?invite=${encodeURIComponent(invite)}`
      : `${window.location.origin}/portal/${pmaId}`;
    navigator.clipboard.writeText(url);
    toast({
      title: "Link Copied",
      description: `Portal link for ${pmaName} copied to clipboard`,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5" />
          Clinic Filing Status
        </CardTitle>
        <CardDescription>
          Overview of all {divisions.length} divisional clinic PMAs and their compliance status
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Clinic Name</TableHead>
              <TableHead>State</TableHead>
              <TableHead>EIN</TableHead>
              <TableHead>Filing Stage</TableHead>
              <TableHead>Portal Progress</TableHead>
              <TableHead>Admin Approval</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {divisions.map((pma) => {
              const { stage, color } = getFilingStage(pma);
              const isReadyForApproval = pma.ein && pma.documentsFiledAt;
              return (
                <TableRow key={pma.id} data-testid={`row-clinic-${pma.id}`}>
                  <TableCell className="font-medium">
                    {editingId === pma.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="h-8 text-sm"
                          data-testid={`input-rename-${pma.id}`}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") saveEditing();
                            if (e.key === "Escape") cancelEditing();
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={saveEditing}
                          disabled={renameMutation.isPending}
                          data-testid={`button-save-rename-${pma.id}`}
                        >
                          <Check className="h-4 w-4 text-green-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={cancelEditing}
                          data-testid={`button-cancel-rename-${pma.id}`}
                        >
                          <X className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 group">
                        <span>{pma.name}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 shrink-0 invisible group-hover:visible"
                          onClick={() => startEditing(pma)}
                          title="Rename PMA"
                          data-testid={`button-rename-${pma.id}`}
                        >
                          <PenLine className="h-3 w-3" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{pma.state}</TableCell>
                  <TableCell>{pma.ein || "—"}</TableCell>
                  <TableCell>
                    <span className={color}>{stage}</span>
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const step = getPortalStep(pma);
                      const totalSteps = (pma as any).isExistingPma ? 3 : 5;
                      if (step === null) return <span className="text-muted-foreground text-sm">Not started</span>;
                      if (step >= totalSteps) return (
                        <Badge className="bg-green-500/10 text-green-600 border-green-500/20">
                          <CheckCircle className="h-3 w-3 mr-1" />
                          Complete
                        </Badge>
                      );
                      return (
                        <div className="flex items-center gap-2">
                          <Progress value={(step / totalSteps) * 100} className="h-2 w-16" />
                          <span className="text-sm text-muted-foreground">{step}/{totalSteps}</span>
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell>
                    {pma.adminApproved ? (
                      <div className="flex items-center gap-2">
                        <Badge className="bg-green-500/10 text-green-600 border-green-500/20">
                          <CheckCircle className="h-3 w-3 mr-1" />
                          Approved
                        </Badge>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => revokeMutation.mutate(pma.id)}
                          disabled={revokeMutation.isPending}
                          title="Revoke approval"
                          data-testid={`button-revoke-${pma.id}`}
                        >
                          <XCircle className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    ) : isReadyForApproval ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        onClick={() => approveMutation.mutate(pma.id)}
                        disabled={approveMutation.isPending}
                        data-testid={`button-approve-${pma.id}`}
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Approve
                      </Button>
                    ) : (
                      <span className="text-muted-foreground text-sm">Not ready</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => copyPortalLink(pma.id, pma.name)}
                        title="Copy portal link"
                        data-testid={`button-copy-link-${pma.id}`}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Link href={`/portal/${pma.id}`}>
                        <Button variant="ghost" size="icon" title="Open portal" data-testid={`button-open-portal-${pma.id}`}>
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                      </Link>
                      <Link href={`/pma/${pma.id}`}>
                        <Button variant="ghost" size="icon" title="View details" data-testid={`button-details-${pma.id}`}>
                          <ArrowRight className="h-4 w-4" />
                        </Button>
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ComplianceStats({ divisions }: { divisions: Pma[] }) {
  const inProgress = divisions.filter(p => !p.articlesOfAssociation && !p.bylaws && !p.ein && p.portalFormData).length;
  const notStarted = divisions.filter(p => !p.articlesOfAssociation && !p.bylaws && !p.ein && !p.portalFormData).length;
  const einPending = divisions.filter(p => (p.articlesOfAssociation || p.bylaws) && !p.ein).length;
  const form8832Pending = divisions.filter(p => p.ein && !p.form8832Filed).length;
  const form1120Pending = divisions.filter(p => p.form8832Filed && !p.form1120Filed).length;
  const fullyCompliant = divisions.filter(p => p.form1120Filed).length;

  const stages = [
    { label: "Not Started", count: notStarted, color: "bg-muted" },
    { label: "In Progress", count: inProgress, color: "bg-purple-500" },
    { label: "EIN Pending", count: einPending, color: "bg-orange-500" },
    { label: "Form 8832 Pending", count: form8832Pending, color: "bg-yellow-500" },
    { label: "Form 1120 Pending", count: form1120Pending, color: "bg-blue-500" },
    { label: "Fully Compliant", count: fullyCompliant, color: "bg-green-500" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Compliance Overview</CardTitle>
        <CardDescription>Filing status across all divisional clinics</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex h-4 rounded-full overflow-hidden">
          {stages.map((stage, i) => (
            stage.count > 0 && (
              <div
                key={i}
                className={`${stage.color} transition-all`}
                style={{ width: `${(stage.count / divisions.length) * 100}%` }}
                title={`${stage.label}: ${stage.count}`}
              />
            )
          ))}
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-sm">
          {stages.map((stage, i) => (
            <div key={i}>
              <div className="font-semibold text-lg">{stage.count}</div>
              <div className="text-muted-foreground text-xs">{stage.label}</div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: pmas = [], isLoading } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const parentPmas = pmas.filter((p) => !p.parentId);
  const divisions = pmas.filter((p) => p.parentId);
  const totalDivisions = divisions.length;
  const fullyCompliant = divisions.filter((p) => p.form1120Filed).length;
  const withEin = divisions.filter((p) => p.ein).length;
  const adminApproved = divisions.filter((p) => p.adminApproved).length;

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground">Overview of your PMA network</p>
        </div>
        <DashboardSkeleton />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <PageMeta title="Dashboard" description="Overview of your PMA network filing status and compliance." />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground">Overview of your PMA network</p>
        </div>
        <Link href="/pma/new">
          <Button className="gap-2" data-testid="button-create-pma">
            <Plus className="h-4 w-4" />
            New PMA
          </Button>
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Clinic Divisions"
          value={totalDivisions}
          icon={Building2}
          description={`Across ${new Set(divisions.map(d => d.state).filter(Boolean)).size} states`}
        />
        <StatsCard
          title="EINs Obtained"
          value={withEin}
          icon={FileText}
          description={`${totalDivisions - withEin} clinics still pending`}
        />
        <StatsCard
          title="Fully Compliant"
          value={fullyCompliant}
          icon={CheckCircle2}
          description={totalDivisions > 0 ? `${Math.round((fullyCompliant / totalDivisions) * 100)}% of clinics` : "No divisions yet"}
        />
        <StatsCard
          title="Admin Approved"
          value={adminApproved}
          icon={ShieldCheck}
          description={`${totalDivisions - adminApproved} awaiting review`}
        />
      </div>

      {parentPmas.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
              <Building2 className="h-8 w-8 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold mb-2">No PMAs yet</h3>
            <p className="text-muted-foreground text-center mb-4 max-w-md">
              Get started by creating your first Private Membership Association. 
              You can set up Forgotten Formula PMA as your parent organization.
            </p>
            <Link href="/pma/new">
              <Button className="gap-2" data-testid="button-create-first-pma">
                <Plus className="h-4 w-4" />
                Create Your First PMA
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList>
            <TabsTrigger value="overview" data-testid="tab-overview">Overview</TabsTrigger>
            <TabsTrigger value="compliance" data-testid="tab-compliance">Compliance Status</TabsTrigger>
          </TabsList>
          
          <TabsContent value="overview" className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold mb-4">Parent Organizations</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {parentPmas.map((pma) => (
                  <PmaCard 
                    key={pma.id} 
                    pma={pma} 
                    childCount={pmas.filter((p) => p.parentId === pma.id).length}
                  />
                ))}
              </div>
            </div>

            {totalDivisions > 0 && (
              <div>
                <h2 className="text-lg font-semibold mb-4">Recent Divisional PMAs</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pmas
                    .filter((p) => p.parentId)
                    .slice(0, 6)
                    .map((pma) => (
                      <PmaCard key={pma.id} pma={pma} childCount={0} />
                    ))}
                </div>
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="compliance" className="space-y-6">
            {totalDivisions > 0 && (
              <>
                <ComplianceStats divisions={divisions} />
                <ComplianceTable pmas={pmas} divisions={divisions} />
              </>
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
