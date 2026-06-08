import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import { Building2, FileText, CheckCircle2, Circle, Clock, Download, Edit, ChevronRight, Bot, ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import type { Pma, FilingStep, Document } from "@shared/schema";
import { FilingWizard } from "@/components/FilingWizard";
import { DocumentList } from "@/components/DocumentList";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useState } from "react";

interface PmaWithRelations extends Pma {
  filingSteps?: FilingStep[];
  documents?: Document[];
  children?: Pma[];
  parent?: Pma;
}

function getStatusIcon(status: string) {
  switch (status) {
    case "completed":
      return <CheckCircle2 className="h-5 w-5 text-green-500" />;
    case "in_progress":
      return <Clock className="h-5 w-5 text-yellow-500" />;
    default:
      return <Circle className="h-5 w-5 text-muted-foreground" />;
  }
}

function getFilingProgress(pma: Pma): { completed: number; total: number } {
  let completed = 0;
  const total = 5;
  if (pma.articlesOfAssociation) completed++;
  if (pma.bylaws) completed++;
  if (pma.ein) completed++;
  if (pma.form8832Filed) completed++;
  if (pma.form1120Filed) completed++;
  return { completed, total };
}

function DetailSkeleton() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center gap-4 mb-6">
        <Skeleton className="h-8 w-8" />
        <div>
          <Skeleton className="h-6 w-48 mb-2" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
        <div>
          <Skeleton className="h-48 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export default function PmaDetail() {
  const { id } = useParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState("overview");

  const { data: pma, isLoading, error } = useQuery<PmaWithRelations>({
    queryKey: ["/api/pmas", id],
    enabled: !!id,
  });

  const { data: allPmas = [] } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  if (isLoading) return <DetailSkeleton />;

  if (error || !pma) {
    return (
      <div className="p-6 flex flex-col items-center justify-center min-h-[50vh]">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">PMA Not Found</h2>
          <p className="text-muted-foreground mb-4">The requested PMA could not be found.</p>
          <Link href="/">
            <Button variant="outline" className="gap-2">
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const progress = getFilingProgress(pma);
  const childPmas = allPmas.filter((p) => p.parentId === pma.id);
  const parentPma = pma.parentId ? allPmas.find((p) => p.id === pma.parentId) : null;

  const filingSteps = [
    {
      step: 1,
      name: "Constitutional Foundation",
      description: "Create Articles of Association and Bylaws",
      status: pma.articlesOfAssociation && pma.bylaws ? "completed" : "pending",
    },
    {
      step: 2,
      name: "Obtain EIN",
      description: "Apply for Federal Employer Identification Number",
      status: pma.ein ? "completed" : "pending",
    },
    {
      step: 3,
      name: "File Form 8832",
      description: "Entity Classification Election to be taxed as corporation",
      status: pma.form8832Filed ? "completed" : "pending",
    },
    {
      step: 4,
      name: "File Form 1120",
      description: "Annual U.S. Corporation Income Tax Return",
      status: pma.form1120Filed ? "completed" : "pending",
    },
  ];

  return (
    <div className="p-6 space-y-6">
      <PageMeta title={pma.name} description={`Details and filing status for ${pma.name} PMA.`} />
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center">
            <Building2 className="h-6 w-6 text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold">{pma.name}</h1>
              <Badge variant={pma.status === "active" ? "default" : "secondary"}>
                {pma.status}
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              {parentPma && (
                <>
                  <Link href={`/pma/${parentPma.id}`} className="hover:underline">
                    {parentPma.name}
                  </Link>
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
              <span>{pma.state}{pma.city ? `, ${pma.city}` : ""}</span>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/assistant?pma=${pma.id}`}>
            <Button variant="outline" className="gap-2" data-testid="button-ai-assist">
              <Bot className="h-4 w-4" />
              AI Assistant
            </Button>
          </Link>
          <Link href={`/pma/${pma.id}/edit`}>
            <Button variant="outline" className="gap-2" data-testid="button-edit-pma">
              <Edit className="h-4 w-4" />
              Edit
            </Button>
          </Link>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="overview" data-testid="tab-overview">Overview</TabsTrigger>
          <TabsTrigger value="filing" data-testid="tab-filing">Filing Wizard</TabsTrigger>
          <TabsTrigger value="documents" data-testid="tab-documents">Documents</TabsTrigger>
          {childPmas.length > 0 && (
            <TabsTrigger value="divisions" data-testid="tab-divisions">Divisions</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="overview" className="mt-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Filing Progress</CardTitle>
                  <CardDescription>
                    {progress.completed} of {progress.total} steps completed
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Progress value={(progress.completed / progress.total) * 100} className="h-3" />
                  
                  <div className="space-y-3 mt-6">
                    {filingSteps.map((step) => (
                      <div 
                        key={step.step}
                        className="flex items-center gap-4 p-3 rounded-lg bg-muted/50"
                      >
                        {getStatusIcon(step.status)}
                        <div className="flex-1">
                          <div className="font-medium">{step.name}</div>
                          <div className="text-sm text-muted-foreground">{step.description}</div>
                        </div>
                        {step.status === "completed" ? (
                          <Badge variant="outline" className="text-green-600 border-green-200 bg-green-50 dark:bg-green-950/20">
                            Completed
                          </Badge>
                        ) : (
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => setActiveTab("filing")}
                            data-testid={`button-start-step-${step.step}`}
                          >
                            Start
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <div className="text-sm text-muted-foreground">Entity Type</div>
                    <div className="font-medium">{pma.entityType || "Unincorporated Association"}</div>
                  </div>
                  <Separator />
                  <div>
                    <div className="text-sm text-muted-foreground">EIN</div>
                    <div className="font-medium">{pma.ein || "Not assigned"}</div>
                  </div>
                  <Separator />
                  <div>
                    <div className="text-sm text-muted-foreground">State</div>
                    <div className="font-medium">{pma.state}</div>
                  </div>
                  {pma.city && (
                    <>
                      <Separator />
                      <div>
                        <div className="text-sm text-muted-foreground">City</div>
                        <div className="font-medium">{pma.city}</div>
                      </div>
                    </>
                  )}
                  <Separator />
                  <div>
                    <div className="text-sm text-muted-foreground">Tax Year</div>
                    <div className="font-medium">{pma.taxYear || new Date().getFullYear()}</div>
                  </div>
                </CardContent>
              </Card>

              {childPmas.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Divisional PMAs</CardTitle>
                    <CardDescription>{childPmas.length} clinic divisions</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {childPmas.slice(0, 5).map((child) => (
                        <Link key={child.id} href={`/pma/${child.id}`}>
                          <div className="flex items-center gap-3 p-2 rounded-lg hover-elevate cursor-pointer">
                            <Building2 className="h-4 w-4 text-muted-foreground" />
                            <span className="text-sm">{child.name}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                    {childPmas.length > 5 && (
                      <Button variant="ghost" className="w-full mt-2" onClick={() => setActiveTab("divisions")}>
                        View all {childPmas.length} divisions
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="filing" className="mt-6">
          <FilingWizard pma={pma} />
        </TabsContent>

        <TabsContent value="documents" className="mt-6">
          <DocumentList pmaId={pma.id} />
        </TabsContent>

        {childPmas.length > 0 && (
          <TabsContent value="divisions" className="mt-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {childPmas.map((child) => {
                const childProgress = getFilingProgress(child);
                return (
                  <Card key={child.id} className="hover-elevate">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                          <Building2 className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <CardTitle className="text-base">{child.name}</CardTitle>
                          <CardDescription>{child.state}{child.city ? `, ${child.city}` : ""}</CardDescription>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2 mb-4">
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">Progress</span>
                          <span>{Math.round((childProgress.completed / childProgress.total) * 100)}%</span>
                        </div>
                        <Progress value={(childProgress.completed / childProgress.total) * 100} className="h-2" />
                      </div>
                      <Link href={`/pma/${child.id}`}>
                        <Button variant="outline" className="w-full" data-testid={`button-view-division-${child.id}`}>
                          View Details
                        </Button>
                      </Link>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
