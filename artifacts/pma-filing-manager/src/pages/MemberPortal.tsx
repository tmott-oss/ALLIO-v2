import { useParams, Link } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FileText, CheckCircle, Building2, User, Shield, FileCheck,
  AlertCircle, Loader2, HelpCircle, ChevronDown, ChevronUp,
  Calendar, Mail
} from "lucide-react";
import { SiWhatsapp } from "react-icons/si";
import { usePortalState } from "@/hooks/use-portal-state";
import { SusanContact } from "@/components/SusanContact";
import { ContactForm } from "@/components/ContactForm";
import { PortalChatWidget } from "@/components/PortalChatWidget";
import { ExistingPmaPortal } from "@/components/portal/ExistingPmaPortal";
import { ClinicInfoStep } from "@/components/portal/ClinicInfoStep";
import { OfficersStep } from "@/components/portal/OfficersStep";
import { GovernanceStep } from "@/components/portal/GovernanceStep";
import { DocumentsStep } from "@/components/portal/DocumentsStep";
import { EinFilingStep } from "@/components/portal/EinFilingStep";
import { DocumentSubmissionCard } from "@/components/portal/DocumentSubmissionSection";
import { isTruthy } from "@/lib/portal-types";

export default function MemberPortal() {
  const { pmaId } = useParams<{ pmaId: string }>();
  const state = usePortalState(pmaId);

  const {
    pma, pmaLoading, currentStep, setCurrentStep,
    showEditHelp, setShowEditHelp, saveProgressMutation,
    wizardStepNames, currentWizardStep, totalWizardSteps, wizardProgressPercentage
  } = state;

  if (pmaLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  if (!pma) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardContent className="p-12 text-center">
            <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">PMA Not Found</h2>
            <p className="text-muted-foreground">
              The clinic PMA you're looking for doesn't exist or the link is invalid.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isExisting = !!pma.isExistingPma;

  if (isExisting) {
    return <ExistingPmaPortal state={state} />;
  }

  return (
    <div className="container mx-auto p-6 max-w-4xl">
      <PageMeta title={`${pma.name} Portal`} description={`Filing portal for ${pma.name} — manage PMA documents, officers, and compliance.`} />
      <Card className="mb-6 border-primary/20 bg-primary/5 print:hidden">
        <CardContent className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Shield className="h-8 w-8 text-primary" />
              <div>
                <p className="font-semibold text-primary">Forgotten Formula PMA Network</p>
                <p className="text-sm text-muted-foreground">
                  Division prepared by Michael Blake, Trustee - No Filing Fee
                </p>
              </div>
            </div>
            <Badge variant="secondary" className="hidden sm:flex">
              Constitutional Protection
            </Badge>
          </div>
        </CardContent>
      </Card>

      <div className="mb-6 print:hidden">
        <SusanContact />
      </div>

      <div className="mb-8 print:hidden">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 rounded-lg bg-primary flex items-center justify-center">
            <Building2 className="h-6 w-6 text-primary-foreground" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">{pma.name}</h1>
            <p className="text-muted-foreground">Divisional PMA Filing Portal</p>
          </div>
        </div>

        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium">Filing Progress</span>
              <span className="text-sm text-muted-foreground">{currentWizardStep} of {totalWizardSteps} steps</span>
            </div>
            <Progress value={wizardProgressPercentage} className="h-2" />
            <div className="flex justify-between mt-4">
              {wizardStepNames.map((stepName, i) => {
                const stepNum = i + 1;
                const isCompleted = stepNum < currentWizardStep;
                const isCurrent = stepNum === currentWizardStep;
                return (
                  <div key={stepName} className="flex flex-col items-center">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      isCompleted ? "bg-green-500 text-white" :
                      isCurrent ? "bg-primary text-primary-foreground" :
                      "bg-muted text-muted-foreground"
                    }`}>
                      {isCompleted ? <CheckCircle className="w-4 h-4" /> : stepNum}
                    </div>
                    <span className="text-xs mt-1 text-center max-w-20">{stepName}</span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {(isTruthy(pma.articlesOfAssociation) || isTruthy(pma.bylaws)) && (
        <div className="flex items-center gap-3 p-3 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-lg print:hidden">
          <FileText className="h-5 w-5 text-blue-600 shrink-0" />
          <span className="text-sm text-blue-800 dark:text-blue-200 flex-1">
            Your formation documents are ready. View, download, or email them anytime.
          </span>
          <Link href={`/portal/${pmaId}/documents`}>
            <Button variant="outline" size="sm" className="border-blue-300 text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:text-blue-300" data-testid="button-view-my-documents">
              <FileText className="h-4 w-4 mr-1" /> View My Documents
            </Button>
          </Link>
        </div>
      )}

      {currentWizardStep > 1 && (
        <EditHelpBanner
          showEditHelp={showEditHelp}
          setShowEditHelp={setShowEditHelp}
          setCurrentStep={setCurrentStep}
        />
      )}

      <Tabs value={`step-${currentStep}`} className="space-y-6">
        <TabsList className="grid w-full grid-cols-5 print:hidden">
          <TabsTrigger value="step-1" onClick={() => setCurrentStep(1)}>
            <Building2 className="w-4 h-4 mr-2" />
            Clinic Info
          </TabsTrigger>
          <TabsTrigger value="step-2" onClick={() => setCurrentStep(2)}>
            <User className="w-4 h-4 mr-2" />
            Officers
          </TabsTrigger>
          <TabsTrigger value="step-3" onClick={() => setCurrentStep(3)}>
            <Shield className="w-4 h-4 mr-2" />
            Governance
          </TabsTrigger>
          <TabsTrigger value="step-4" onClick={() => setCurrentStep(4)}>
            <FileText className="w-4 h-4 mr-2" />
            Documents
          </TabsTrigger>
          <TabsTrigger value="step-5" onClick={() => setCurrentStep(5)}>
            <FileCheck className="w-4 h-4 mr-2" />
            EIN Filing
          </TabsTrigger>
        </TabsList>

        <TabsContent value="step-1">
          <ClinicInfoStep state={state} />
        </TabsContent>

        <TabsContent value="step-2">
          <OfficersStep state={state} />
        </TabsContent>

        <TabsContent value="step-3">
          <GovernanceStep state={state} />
        </TabsContent>

        <TabsContent value="step-4">
          <DocumentsStep state={state} />
        </TabsContent>

        <TabsContent value="step-5">
          <EinFilingStep state={state} />
        </TabsContent>
      </Tabs>

      <Card className="mt-6 print:hidden">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Shield className="w-8 h-8 text-primary" />
              <div>
                <p className="font-semibold">Part of Forgotten Formula PMA</p>
                <p className="text-sm text-muted-foreground">
                  Your divisional PMA operates under the constitutional protections and SOPs of the parent organization
                </p>
              </div>
            </div>
            <Badge variant="secondary">Divisional PMA</Badge>
          </div>
        </CardContent>
      </Card>

      <DocumentSubmissionCard pmaId={pma.id} />

      <Card className="mt-6 print:hidden">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-green-100 dark:bg-green-900 flex items-center justify-center">
                <Calendar className="w-5 h-5 text-green-700 dark:text-green-300" />
              </div>
              <div>
                <p className="font-semibold">QuickBooks & Accounting Setup</p>
                <p className="text-sm text-muted-foreground">
                  Set up QuickBooks with our certified accountant, Susan Carlton
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href="https://wa.me/15854023651"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-quickbooks-whatsapp"
              >
                <Button variant="outline" className="gap-2">
                  <SiWhatsapp className="w-4 h-4 text-green-600" />
                  WhatsApp
                </Button>
              </a>
              <a
                href="mailto:susan@carltontax.com"
                data-testid="link-quickbooks-email"
              >
                <Button variant="outline" className="gap-2">
                  <Mail className="w-4 h-4" />
                  Email
                </Button>
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 print:hidden">
        <ContactForm pmaId={pma.id} pmaName={pma.name} />
      </div>

      <PortalChatWidget pmaId={pma.id} currentStep={currentStep} />
    </div>
  );
}

function EditHelpBanner({
  showEditHelp,
  setShowEditHelp,
  setCurrentStep,
}: {
  showEditHelp: boolean;
  setShowEditHelp: (v: boolean) => void;
  setCurrentStep: (v: number) => void;
}) {
  return (
    <div className="print:hidden" data-testid="banner-edit-help">
      <button
        onClick={() => setShowEditHelp(!showEditHelp)}
        className="w-full flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/40 transition-colors text-left"
        data-testid="button-toggle-edit-help"
      >
        <HelpCircle className="h-5 w-5 shrink-0" />
        <span className="text-sm font-medium flex-1">Need to fix a typo, update your address, or change officer details?</span>
        {showEditHelp ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </button>
      {showEditHelp && (
        <div className="mt-1 p-4 bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-800 border-t-0 rounded-b-lg space-y-3">
          <p className="text-sm text-amber-900 dark:text-amber-100 font-medium">
            You can edit your information anytime — here's how:
          </p>
          <ol className="text-sm text-amber-800 dark:text-amber-200 space-y-2 list-decimal list-inside">
            <li>
              <strong>Click the tab</strong> for the section you need to change — 
              <button onClick={() => { setCurrentStep(1); setShowEditHelp(false); }} className="underline font-semibold hover:text-amber-600" data-testid="link-edit-clinic-info">Clinic Info</button>, 
              <button onClick={() => { setCurrentStep(2); setShowEditHelp(false); }} className="underline font-semibold hover:text-amber-600" data-testid="link-edit-officers">Officers</button>, or 
              <button onClick={() => { setCurrentStep(3); setShowEditHelp(false); }} className="underline font-semibold hover:text-amber-600" data-testid="link-edit-governance">Governance</button>
            </li>
            <li><strong>Make your changes</strong> and click <strong>"Save & Continue"</strong> to update your information</li>
            <li>If your address, officer names, or other details appear in your Articles & Bylaws, go to the <button onClick={() => { setCurrentStep(4); setShowEditHelp(false); }} className="underline font-semibold hover:text-amber-600" data-testid="link-edit-documents">Documents</button> tab and <strong>re-generate</strong> them — the updated documents will include your corrections and be emailed to you automatically</li>
          </ol>
          <p className="text-xs text-amber-700 dark:text-amber-300 italic">
            Your Member Contract and Network Agreement are not affected by address or officer changes — only the AI-generated Articles & Bylaws need to be re-generated.
          </p>
        </div>
      )}
    </div>
  );
}
