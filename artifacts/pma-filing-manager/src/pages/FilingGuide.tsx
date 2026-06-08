import { useState } from "react";
import { PageMeta } from "@/components/PageMeta";
import { 
  ChevronLeft, ChevronRight, Printer, CheckCircle, Building2, 
  Users, FileText, Shield, Scale, ArrowRight, Download, Play,
  ClipboardCheck, Phone, Globe, FileCheck, Award
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useLocation } from "wouter";

interface Step {
  id: number;
  title: string;
  subtitle: string;
  icon: any;
  content: string[];
  tips: string[];
  timeEstimate: string;
  action?: string;
  actionUrl?: string;
}

const FILING_STEPS: Step[] = [
  {
    id: 1,
    title: "Access Your Clinic Portal",
    subtitle: "Start your filing journey",
    icon: Building2,
    content: [
      "Visit the unified portal at /portal",
      "Search for your clinic by typing its name in the search box",
      "Click your clinic in the list OR use the Proceed button to go to the first match",
      "Your clinic is already set up as a division of Forgotten Formula PMA"
    ],
    tips: [
      "Type part of your clinic name to filter the list quickly",
      "Each clinic has its own unique filing portal",
      "Your progress is automatically saved"
    ],
    timeEstimate: "2 minutes",
    action: "Go to Portal",
    actionUrl: "/portal"
  },
  {
    id: 2,
    title: "Enter Clinic Information",
    subtitle: "Step 1 of the wizard",
    icon: ClipboardCheck,
    content: [
      "Enter your clinic's physical address",
      "Select the state where your clinic operates",
      "Choose a formation date (typically today's date)",
      "Define your clinic's primary purpose (e.g., 'Providing natural health services to private members')"
    ],
    tips: [
      "Use your clinic's official business address",
      "The purpose statement will appear in your legal documents",
      "Be specific but concise with your purpose"
    ],
    timeEstimate: "5 minutes"
  },
  {
    id: 3,
    title: "Add Officer Information",
    subtitle: "Step 2 of the wizard",
    icon: Users,
    content: [
      "Enter the Principal Officer's full legal name",
      "Select their title (Trustee, 1st Trustee, 2nd Trustee, Secretary, or Treasurer)",
      "Provide contact information (phone and email)",
      "Note: SSN is for YOUR reference only when applying for EIN - we do NOT store it"
    ],
    tips: [
      "The Principal Officer is typically the clinic owner or lead physician",
      "PMA officer titles differ from corporate titles",
      "You can update officer information later if needed"
    ],
    timeEstimate: "5 minutes"
  },
  {
    id: 4,
    title: "Set Governance Rules",
    subtitle: "Step 3 of the wizard",
    icon: Scale,
    content: [
      "Define membership requirements (who can join your PMA)",
      "Choose your governance structure",
      "Set meeting frequency (monthly, quarterly, annually)",
      "Establish voting rights and dissolution procedures"
    ],
    tips: [
      "Keep governance simple but comprehensive",
      "Annual meetings are sufficient for most clinics",
      "Standard governance protects your constitutional rights"
    ],
    timeEstimate: "10 minutes"
  },
  {
    id: 5,
    title: "Generate Your Legal Documents",
    subtitle: "Step 4 of the wizard",
    icon: FileText,
    content: [
      "Choose AI-generated documents OR upload your own custom documents",
      "AI creates Articles of Association using proper PMA legal framework",
      "AI generates Bylaws and Member Contract based on your clinic's info",
      "All documents follow constitutional protection principles (1st & 14th Amendment)"
    ],
    tips: [
      "Documents are customized with your clinic's name, state, and officers",
      "Member Contracts are what patients sign to join your divisional PMA",
      "Print all documents and keep them on file at your clinic"
    ],
    timeEstimate: "10-15 minutes"
  },
  {
    id: 6,
    title: "Apply for Your EIN",
    subtitle: "Step 5 of the wizard",
    icon: Globe,
    content: [
      "Visit the IRS website (link provided in the wizard)",
      "Complete the online EIN application (Form SS-4)",
      "Use your clinic information and Principal Officer details",
      "Receive your EIN immediately upon completion"
    ],
    tips: [
      "The IRS EIN application is FREE and takes about 15 minutes",
      "Apply online at irs.gov - it's the fastest method",
      "Keep your EIN confirmation letter safe"
    ],
    timeEstimate: "15 minutes",
    action: "IRS EIN Application",
    actionUrl: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online"
  },
  {
    id: 7,
    title: "Complete Your Filing",
    subtitle: "Final steps",
    icon: FileCheck,
    content: [
      "Enter your EIN in the portal once received",
      "Click 'Mark Documents as Filed' to confirm your documents are on file",
      "Your Compliance Certificate will be generated automatically",
      "Print your certificate and keep it with your other documents"
    ],
    tips: [
      "Keep all documents together in a safe location",
      "Your compliance status is tracked in the system",
      "You can access your portal anytime to view your filing status"
    ],
    timeEstimate: "5 minutes"
  },
  {
    id: 8,
    title: "Maintain Your PMA",
    subtitle: "Ongoing compliance",
    icon: Award,
    content: [
      "Hold annual member meetings as specified in your bylaws",
      "Keep meeting minutes on file",
      "Update member information as needed",
      "File Form 1120 annually if required (system will remind you)"
    ],
    tips: [
      "Set calendar reminders for annual meetings",
      "The PMA Agent can help with ongoing compliance questions",
      "Contact Forgotten Formula PMA if you need assistance"
    ],
    timeEstimate: "Ongoing"
  }
];

export default function FilingGuide() {
  const [currentStep, setCurrentStep] = useState(0);
  const [, setLocation] = useLocation();

  const step = FILING_STEPS[currentStep];
  const progress = ((currentStep + 1) / FILING_STEPS.length) * 100;

  const handlePrint = () => {
    window.print();
  };

  const goToNext = () => {
    if (currentStep < FILING_STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    }
  };

  const goToPrev = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <PageMeta title="Filing Guide" description="Step-by-step PMA filing guide covering formation, EIN, Form 8832, and Form 1120." />
      <div className="bg-gradient-to-r from-primary/10 to-blue-500/10 border-b">
        <div className="container mx-auto px-4 py-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold flex items-center gap-3">
                <Play className="h-8 w-8 text-primary" />
                PMA Filing Guide
              </h1>
              <p className="text-muted-foreground mt-2">
                Step-by-step walkthrough to get your clinic compliant
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={handlePrint} data-testid="button-print-guide">
                <Printer className="h-4 w-4 mr-2" />
                Print Guide
              </Button>
              <Button onClick={() => setLocation("/printable-checklist")} data-testid="button-printable-checklist">
                <Download className="h-4 w-4 mr-2" />
                Printable Checklist
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        {/* Progress Bar */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium">
              Step {currentStep + 1} of {FILING_STEPS.length}
            </span>
            <span className="text-sm text-muted-foreground">
              {Math.round(progress)}% Complete
            </span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        {/* Step Navigation Pills */}
        <div className="flex flex-wrap gap-2 mb-8 print:hidden">
          {FILING_STEPS.map((s, idx) => (
            <Button
              key={s.id}
              variant={idx === currentStep ? "default" : "outline"}
              size="sm"
              onClick={() => setCurrentStep(idx)}
              className="flex items-center gap-1"
              data-testid={`button-step-${idx + 1}`}
            >
              {idx < currentStep && <CheckCircle className="h-3 w-3 text-green-500" />}
              <span className="hidden sm:inline">{s.title}</span>
              <span className="sm:hidden">{idx + 1}</span>
            </Button>
          ))}
        </div>

        {/* Main Content Card */}
        <Card className="mb-8">
          <CardHeader className="border-b bg-muted/30">
            <div className="flex items-start justify-between flex-wrap gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-full bg-primary/10">
                  <step.icon className="h-8 w-8 text-primary" />
                </div>
                <div>
                  <Badge variant="secondary" className="mb-2">Step {step.id}</Badge>
                  <CardTitle className="text-2xl">{step.title}</CardTitle>
                  <CardDescription className="text-base">{step.subtitle}</CardDescription>
                </div>
              </div>
              <div className="text-right">
                <Badge variant="outline" className="text-sm">
                  {step.timeEstimate}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6">
            <div className="grid md:grid-cols-2 gap-8">
              {/* What to do */}
              <div>
                <h3 className="font-semibold text-lg mb-4 flex items-center gap-2">
                  <CheckCircle className="h-5 w-5 text-green-500" />
                  What You'll Do
                </h3>
                <ul className="space-y-3">
                  {step.content.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-3">
                      <div className="mt-1 h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <span className="text-xs font-semibold text-primary">{idx + 1}</span>
                      </div>
                      <span className="text-muted-foreground">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Tips */}
              <div className="bg-blue-50 dark:bg-blue-950/30 rounded-lg p-4">
                <h3 className="font-semibold text-lg mb-4 flex items-center gap-2">
                  <Shield className="h-5 w-5 text-blue-500" />
                  Pro Tips
                </h3>
                <ul className="space-y-3">
                  {step.tips.map((tip, idx) => (
                    <li key={idx} className="flex items-start gap-3">
                      <ArrowRight className="h-4 w-4 text-blue-500 mt-1 flex-shrink-0" />
                      <span className="text-sm">{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Action Button */}
            {step.action && step.actionUrl && (
              <div className="mt-6 pt-6 border-t">
                <Button 
                  onClick={() => {
                    if (step.actionUrl?.startsWith("http")) {
                      window.open(step.actionUrl, "_blank");
                    } else {
                      setLocation(step.actionUrl!);
                    }
                  }}
                  className="w-full md:w-auto"
                  data-testid={`button-action-step-${step.id}`}
                >
                  {step.action}
                  <ArrowRight className="h-4 w-4 ml-2" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Navigation */}
        <div className="flex items-center justify-between print:hidden">
          <Button
            variant="outline"
            onClick={goToPrev}
            disabled={currentStep === 0}
            data-testid="button-prev-step"
          >
            <ChevronLeft className="h-4 w-4 mr-2" />
            Previous
          </Button>
          
          <div className="flex gap-2">
            {currentStep === FILING_STEPS.length - 1 ? (
              <Button onClick={() => setLocation("/portal")} data-testid="button-start-filing">
                Start Filing Now
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            ) : (
              <Button onClick={goToNext} data-testid="button-next-step">
                Next Step
                <ChevronRight className="h-4 w-4 ml-2" />
              </Button>
            )}
          </div>
        </div>

        {/* Quick Reference Card */}
        <Card className="mt-8 print:break-before-page">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Phone className="h-5 w-5" />
              Need Help?
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-3 gap-4">
              <div className="p-4 bg-muted/50 rounded-lg">
                <h4 className="font-semibold mb-2">AI Assistant</h4>
                <p className="text-sm text-muted-foreground mb-3">
                  Get answers to legal questions about PMAs
                </p>
                <Button variant="outline" size="sm" onClick={() => setLocation("/assistant")} data-testid="button-ai-assistant">
                  Ask a Question
                </Button>
              </div>
              <div className="p-4 bg-muted/50 rounded-lg">
                <h4 className="font-semibold mb-2">PMA Agent</h4>
                <p className="text-sm text-muted-foreground mb-3">
                  Automate document generation and filing
                </p>
                <Button variant="outline" size="sm" onClick={() => setLocation("/agent")} data-testid="button-pma-agent">
                  Open Agent
                </Button>
              </div>
              <div className="p-4 bg-muted/50 rounded-lg">
                <h4 className="font-semibold mb-2">FFPMA Network</h4>
                <p className="text-sm text-muted-foreground mb-3">
                  Contact Forgotten Formula PMA for support
                </p>
                <Button variant="outline" size="sm" data-testid="button-contact-ffpma">
                  Contact Trustee
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
