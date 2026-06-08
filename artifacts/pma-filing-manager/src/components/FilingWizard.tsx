import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Circle, ChevronRight, ChevronLeft, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { StepConstitutionalFoundation } from "./filing-steps/StepConstitutionalFoundation";
import { StepObtainEin } from "./filing-steps/StepObtainEin";
import { StepForm8832 } from "./filing-steps/StepForm8832";
import { StepForm1120 } from "./filing-steps/StepForm1120";
import type { WizardFormData } from "./filing-steps/types";
import type { Pma } from "@shared/schema";

interface FilingWizardProps {
  pma: Pma;
}

const FILING_STEPS = [
  {
    id: 1,
    title: "Constitutional Foundation",
    description: "Create your Articles of Association and Bylaws - the foundational documents that establish your PMA under the 1st and 14th Amendments.",
    fields: ["articlesOfAssociation", "bylaws"],
  },
  {
    id: 2,
    title: "Obtain EIN",
    description: "Apply for a Federal Employer Identification Number. Select 'Other' as entity type and specify 'Unincorporated Association'.",
    fields: ["ein"],
  },
  {
    id: 3,
    title: "File Form 8832",
    description: "Submit Entity Classification Election to be classified as an association taxable as a corporation.",
    fields: ["form8832Filed"],
  },
  {
    id: 4,
    title: "File Form 1120",
    description: "File the annual U.S. Corporation Income Tax Return. Due by the 15th day of the 4th month after tax year end.",
    fields: ["form1120Filed"],
  },
];

export function FilingWizard({ pma }: FilingWizardProps) {
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState<WizardFormData>({
    articlesOfAssociation: (pma.articlesOfAssociation as string) || "",
    bylaws: (pma.bylaws as string) || "",
    ein: pma.ein || "",
    form8832Filed: pma.form8832Filed || false,
    form1120Filed: pma.form1120Filed || false,
  });
  const [isGenerating, setIsGenerating] = useState<string | null>(null);

  const updateMutation = useMutation({
    mutationFn: async (data: Partial<typeof formData>) => {
      return apiRequest("PATCH", `/api/pmas/${pma.id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/pmas", String(pma.id)] });
      toast({
        title: "Progress saved",
        description: "Your filing progress has been saved successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to save progress. Please try again.",
        variant: "destructive",
      });
    },
  });

  const generateDocumentMutation = useMutation({
    mutationFn: async (docType: string) => {
      setIsGenerating(docType);
      const response = await apiRequest("POST", `/api/pmas/${pma.id}/generate-document`, { type: docType });
      const json = await response.json();
      return json;
    },
    onSuccess: (data: any, docType) => {
      setIsGenerating(null);
      if (data.content) {
        setFormData((prev) => ({
          ...prev,
          [docType]: data.content,
        }));
        queryClient.invalidateQueries({ queryKey: ['/api/pmas'] });
        queryClient.invalidateQueries({ queryKey: ['/api/pmas', pma.id] });
        queryClient.invalidateQueries({ queryKey: ['/api/drive/files'] });
        toast({
          title: "Document generated and saved",
          description: `Your ${docType === "articlesOfAssociation" ? "Articles of Association" : "Bylaws"} have been generated and saved.`,
        });
      } else {
        toast({
          title: "Generation issue",
          description: "The AI returned an empty response. Please try again.",
          variant: "destructive",
        });
      }
    },
    onError: () => {
      setIsGenerating(null);
      toast({
        title: "Generation failed",
        description: "Failed to generate document. Please try again.",
        variant: "destructive",
      });
    },
  });

  const handlePrintDocument = (docType: string, content: string) => {
    const title = docType === "articlesOfAssociation" ? "Articles of Association" : "Bylaws";
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>${pma.name} - ${title}</title>
            <style>
              body { font-family: 'Times New Roman', serif; max-width: 800px; margin: 40px auto; padding: 20px; line-height: 1.6; color: #000; }
              h1, h2, h3 { margin-top: 1.5em; }
              p { margin: 0.5em 0; }
              @media print { body { margin: 0; padding: 20px; } }
            </style>
          </head>
          <body>
            <div>${content.replace(/\n/g, '<br/>').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/### (.*?)(<br\/>|$)/g, '<h3>$1</h3>').replace(/## (.*?)(<br\/>|$)/g, '<h2>$1</h2>').replace(/# (.*?)(<br\/>|$)/g, '<h1>$1</h1>')}</div>
          </body>
        </html>
      `);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const isStepComplete = (stepId: number) => {
    switch (stepId) {
      case 1:
        return !!(pma.articlesOfAssociation && pma.bylaws);
      case 2:
        return !!pma.ein;
      case 3:
        return pma.form8832Filed;
      case 4:
        return pma.form1120Filed;
      default:
        return false;
    }
  };

  const handleSaveStep = () => {
    const step = FILING_STEPS[currentStep - 1];
    const dataToSave: Record<string, any> = {};
    
    step.fields.forEach((field) => {
      if (field === "articlesOfAssociation" || field === "bylaws") {
        dataToSave[field] = formData[field] ? { content: formData[field] } : null;
      } else {
        dataToSave[field] = formData[field as keyof typeof formData];
      }
    });

    updateMutation.mutate(dataToSave);
  };

  const stepProps = { pma, formData, setFormData };

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <StepConstitutionalFoundation
            {...stepProps}
            isGenerating={isGenerating}
            generateDocumentMutation={generateDocumentMutation}
            handlePrintDocument={handlePrintDocument}
          />
        );
      case 2:
        return <StepObtainEin {...stepProps} />;
      case 3:
        return <StepForm8832 {...stepProps} />;
      case 4:
        return <StepForm1120 {...stepProps} />;
      default:
        return null;
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
      <div className="lg:col-span-1">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Filing Steps</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="space-y-1">
              {FILING_STEPS.map((step) => (
                <button
                  key={step.id}
                  onClick={() => setCurrentStep(step.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                    currentStep === step.id
                      ? "bg-primary/10 border-l-2 border-primary"
                      : "hover:bg-muted/50"
                  }`}
                  data-testid={`button-step-${step.id}`}
                >
                  {isStepComplete(step.id) ? (
                    <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                  ) : (
                    <Circle className="h-5 w-5 text-muted-foreground shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{step.title}</div>
                    <div className="text-xs text-muted-foreground">Step {step.id}</div>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="lg:col-span-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <Badge variant="outline" className="mb-2">Step {currentStep} of 4</Badge>
                <CardTitle>{FILING_STEPS[currentStep - 1].title}</CardTitle>
                <CardDescription>{FILING_STEPS[currentStep - 1].description}</CardDescription>
              </div>
              {isStepComplete(currentStep) && (
                <Badge className="bg-green-500/10 text-green-600 border-green-500/20">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Completed
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {renderStepContent()}

            <div className="flex items-center justify-between mt-8 pt-6 border-t">
              <Button
                variant="outline"
                onClick={() => setCurrentStep((prev) => Math.max(1, prev - 1))}
                disabled={currentStep === 1}
                className="gap-2"
                data-testid="button-prev-step"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={handleSaveStep}
                  disabled={updateMutation.isPending}
                  data-testid="button-save-progress"
                >
                  {updateMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : null}
                  Save Progress
                </Button>
                {currentStep < 4 && (
                  <Button
                    onClick={() => setCurrentStep((prev) => Math.min(4, prev + 1))}
                    className="gap-2"
                    data-testid="button-next-step"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
