import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  FileText, FileCheck, CheckCircle, AlertCircle, ArrowLeft,
  Loader2, Lock, Copy, Info, Award, Users,
  Landmark, Briefcase, ChevronDown, ChevronUp
} from "lucide-react";
import { ComplianceCertificate } from "@/components/ComplianceCertificate";
import irsStep1Img from "@assets/irs-step1-legal-structure.png";
import irsStep2Img from "@assets/irs-step2-additional-types.png";
import irsStep3Img from "@assets/irs-step3-banking-purposes.png";
import type { Pma } from "@shared/schema";
import type { FilingFormData } from "@/lib/portal-types";
import { isTruthy } from "@/lib/portal-types";
import type { PortalState } from "@/hooks/use-portal-state";

interface EinFilingStepProps {
  state: PortalState;
}

export function EinFilingStep({ state }: EinFilingStepProps) {
  const {
    pma, formData, generatedDocs, einValue, setEinValue, copiedField,
    copyToClipboard, saveEinMutation, markDocumentsFiledMutation,
    saveProgressMutation, setCurrentStep, customArticles,
    showBankingGuide, setShowBankingGuide
  } = state;

  if (!pma) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileCheck className="w-5 h-5" />
          EIN Filing & Tax Setup
        </CardTitle>
        <CardDescription>
          Apply for your EIN and complete your federal tax setup
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4 print:hidden">
          <h3 className="font-semibold text-blue-800 dark:text-blue-200 mb-3">Filing Workflow</h3>
          <div className="grid gap-3 text-sm text-blue-700 dark:text-blue-300">
            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0">1</div>
              <div>
                <strong>Apply for EIN (Form SS-4)</strong>
                <p className="text-blue-600 dark:text-blue-400">File at IRS.gov using your clinic info below. You'll receive a NEW EIN instantly.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0">2</div>
              <div>
                <strong>Enter Your New EIN Below</strong>
                <p className="text-blue-600 dark:text-blue-400">Once you receive your EIN, enter it in the field below to save it permanently.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-gray-400 text-white flex items-center justify-center text-xs font-bold shrink-0">3</div>
              <div>
                <strong>Form 8832 & Form 1120 (Later)</strong>
                <p className="text-gray-500 dark:text-gray-400">These federal tax forms come later. Your admin will guide you when it's time.</p>
              </div>
            </div>
          </div>
        </div>

        {(generatedDocs.articles || customArticles) && (
          <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-4 print:hidden">
            <div className="flex items-start gap-3">
              <CheckCircle className="w-6 h-6 text-green-600 mt-0.5" />
              <div>
                <h3 className="font-semibold text-green-800 dark:text-green-200">Documents Ready for Filing</h3>
                <p className="text-sm text-green-700 dark:text-green-300 mt-1">
                  Your Articles of Association and Bylaws have been prepared. These documents 
                  should be <strong>printed and kept with your records at your clinic</strong>. As a private membership 
                  association, these are internal governing documents and are not filed with the state.
                </p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <Badge variant="outline" className="bg-background">
                    <FileText className="h-3 w-3 mr-1" />
                    Articles Ready
                  </Badge>
                  <Badge variant="outline" className="bg-background">
                    <FileText className="h-3 w-3 mr-1" />
                    Bylaws Ready
                  </Badge>
                  {generatedDocs.memberContract && (
                    <Badge variant="outline" className="bg-background">
                      <Users className="h-3 w-3 mr-1" />
                      Member Contract Ready
                    </Badge>
                  )}
                  {generatedDocs.stateAddendum && (
                    <Badge variant="outline" className="bg-background">
                      <FileText className="h-3 w-3 mr-1" />
                      {formData.clinicState} Addendum Ready
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-4 print:hidden">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5" />
            <div>
              <h3 className="font-semibold text-amber-800 dark:text-amber-200">Filing Process</h3>
              <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                PMAs file for an EIN online with the IRS (free, instant). The IRS application is 
                done by you directly - our system guides you through the process and tracks your status.
                <strong> Print your documents and keep them on file at your clinic.</strong>
              </p>
            </div>
          </div>
        </div>

        <div className="bg-blue-50 dark:bg-blue-950 border-l-4 border-blue-500 p-4 print:hidden" data-testid="section-form-8832-info">
          <h3 className="text-lg font-semibold text-blue-900 dark:text-blue-100 mb-2 flex items-center gap-2">
            <Info className="h-5 w-5" />
            Form 8832 - Entity Classification Election
          </h3>
          <p className="text-sm text-blue-800 dark:text-blue-200 mb-2">
            When you applied for your EIN under "Other Non-Profit/Tax-Exempt Organizations," your clinic was initially classified as non-profit. 
            Form 8832 transitions your clinic to a <strong>for-profit unincorporated private association</strong> taxable under the federal corporate tax code.
            This keeps your clinic under constitutional protection without exposing the Mother PMA to the IRS.
          </p>
          <div className="space-y-2 text-sm text-blue-900 dark:text-blue-100">
            <p><strong>What it does:</strong> Transitions your PMA from non-profit EIN status to for-profit association taxable as a corporation</p>
            <p><strong>Your EIN:</strong> Use YOUR clinic's own EIN on this form — the Mother PMA is never involved</p>
            <p><strong>Tax Form:</strong> File Form 1120 annually (U.S. Corporation Income Tax Return)</p>
            <p><strong>Tax Rate:</strong> 21% flat federal corporate tax rate</p>
            <p><strong>When:</strong> File within 75 days of PMA formation for it to be effective from inception</p>
          </div>
          <div className="mt-3 p-3 bg-white dark:bg-background rounded border border-blue-200 dark:border-blue-800">
            <p className="text-sm text-muted-foreground">
              <strong>Need help with Form 8832 or Form 1120?</strong><br />
              Contact Susan Carlton (Tax Professional):<br />
              <a href="tel:+15854023651" className="text-primary hover:underline">+1 (585) 402-3651</a>
              {" | "}
              <a href="mailto:susan@carltontax.com" className="text-primary hover:underline">susan@carltontax.com</a>
            </p>
          </div>
        </div>

        <EinPreFillSection
          pma={pma}
          formData={formData}
          copiedField={copiedField}
          copyToClipboard={copyToClipboard}
        />

        <IrsInstructions />

        <div className="space-y-2 print:hidden">
          {pma.ein ? (
            <>
              <Label htmlFor="ein" className="flex items-center gap-2">
                <Lock className="w-3 h-3" />
                Your PMA's EIN (Saved)
              </Label>
              <div className="flex gap-2 items-center">
                <Input
                  id="ein"
                  data-testid="input-ein"
                  value={pma.ein}
                  disabled
                  className="bg-muted font-mono"
                />
                <div className="flex items-center gap-1 text-green-600">
                  <CheckCircle className="w-4 h-4" />
                  <span className="text-sm">Saved</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Your EIN has been saved and cannot be changed. Contact support if you need to update it.
              </p>
            </>
          ) : (
            <>
              <Label htmlFor="ein">Enter Your NEW EIN (after receiving from IRS)</Label>
              <EinInputWithPreview
                einValue={einValue}
                setEinValue={setEinValue}
                onSave={() => saveEinMutation.mutate()}
                isSaving={saveEinMutation.isPending}
              />
              <p className="text-xs text-muted-foreground">
                After you file Form SS-4 and receive your new EIN from the IRS, enter it here. 
                <strong> This field will be locked once saved.</strong>
              </p>
            </>
          )}
        </div>

        <BankingGuideSection
          pma={pma}
          formData={formData}
          copiedField={copiedField}
          copyToClipboard={copyToClipboard}
          showBankingGuide={showBankingGuide}
          setShowBankingGuide={setShowBankingGuide}
        />

        {(generatedDocs.articles || customArticles) && (
          <div className="border rounded-lg p-4 space-y-3 print:hidden">
            <h3 className="font-semibold flex items-center gap-2">
              <FileCheck className="w-4 h-4" />
              Document Filing Status
            </h3>
            {pma.documentsFiledAt ? (
              <div className="flex items-center gap-2 text-green-600">
                <CheckCircle className="w-5 h-5" />
                <span>Documents marked as filed on {new Date(pma.documentsFiledAt).toLocaleDateString()}</span>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  After you've printed your documents and filed with your state (if required), 
                  mark them as filed to complete this step.
                </p>
                <Button 
                  onClick={() => markDocumentsFiledMutation.mutate()}
                  disabled={markDocumentsFiledMutation.isPending}
                  variant="outline"
                  data-testid="button-mark-filed"
                >
                  {markDocumentsFiledMutation.isPending ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4 mr-2" />
                  )}
                  Mark Documents as Filed
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-between print:hidden">
          <Button variant="outline" onClick={() => setCurrentStep(4)} data-testid="button-prev-step-5">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          <Button onClick={() => saveProgressMutation.mutate()} data-testid="button-save-progress">
            <CheckCircle className="w-4 h-4 mr-2" />
            Save Progress
          </Button>
        </div>

        {pma.ein && (generatedDocs.articles || customArticles || isTruthy(pma.articlesOfAssociation)) && (
          <div className="mt-8 pt-6 border-t print:mt-0 print:pt-0 print:border-0">
            <div className="flex items-center gap-2 mb-4 print:hidden">
              <Award className="w-5 h-5 text-green-600" />
              <h3 className="font-semibold text-green-600">Congratulations! Your PMA Filing is Complete</h3>
            </div>
            <p className="text-sm text-muted-foreground mb-4 print:hidden">
              Your divisional PMA is now compliant. Print your Compliance Certificate for your records.
            </p>
            <ComplianceCertificate 
              pma={pma} 
              officerName={formData.principalOfficerName}
              officerTitle={formData.principalOfficerTitle}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EinPreFillSection({
  pma,
  formData,
  copiedField,
  copyToClipboard,
}: {
  pma: Pma;
  formData: FilingFormData;
  copiedField: string | null;
  copyToClipboard: (text: string, field: string) => void;
}) {
  return (
    <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4 print:hidden">
      <h3 className="font-semibold text-blue-800 dark:text-blue-200 mb-3 flex items-center gap-2">
        <Copy className="w-4 h-4" />
        EIN Application Pre-Fill (Click to Copy)
      </h3>
      <p className="text-xs text-muted-foreground mb-3">
        Click any field to copy it. Use these exact answers when applying for your EIN at IRS.gov.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
        <CopyField label="Legal Name of Entity:" value={pma.name} field="Legal Name" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-legal-name" />
        <CopyField label="Entity Type (specify when prompted):" value="Unincorporated Association" field="Entity Type" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-entity-type" />
        <CopyField label="Street Address:" value={formData.clinicAddress || "Not provided"} field="Street Address" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-address" />
        <CopyField label="City, State, ZIP:" value={`${formData.clinicCity}, ${formData.clinicState} ${formData.clinicZip}`} field="City/State/ZIP" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-city-state" />
        <CopyField label="Responsible Party Name:" value={formData.principalOfficerName || "Not provided"} field="Responsible Party" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-responsible-party" />
        <CopyField label="Reason for Applying:" value="Banking purposes" field="Reason for EIN" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-reason" />
      </div>
    </div>
  );
}

function CopyField({
  label, value, field, copiedField, copyToClipboard, testId
}: {
  label: string;
  value: string;
  field: string;
  copiedField: string | null;
  copyToClipboard: (text: string, field: string) => void;
  testId: string;
}) {
  return (
    <div 
      className="p-2 rounded bg-background cursor-pointer hover-elevate"
      onClick={() => copyToClipboard(value, field)}
      data-testid={testId}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <p className="font-medium flex items-center gap-1">
        {value}
        {copiedField === field ? <CheckCircle className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3 text-muted-foreground" />}
      </p>
    </div>
  );
}

function IrsInstructions() {
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold flex items-center gap-2">
        <AlertCircle className="h-5 w-5 text-orange-500" />
        CRITICAL: How to Find "Unincorporated Association" on IRS.gov
      </h3>
      
      <div className="bg-orange-50 dark:bg-orange-950/30 border-l-4 border-orange-500 p-4">
        <p className="font-semibold text-orange-900 dark:text-orange-100 mb-2">
          The "Unincorporated Association" option is HIDDEN on the IRS form. Follow these exact steps:
        </p>
      </div>

      <div className="space-y-4">
        <div className="flex items-start gap-3 p-4 bg-background border rounded-lg">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-lg">1</div>
          <div className="flex-1">
            <h4 className="font-semibold mb-1">Start Online Application</h4>
            <p className="text-sm text-muted-foreground mb-2">
              Go to: <a href="https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online" 
                        target="_blank" rel="noopener noreferrer"
                        className="text-primary underline">
                IRS.gov Online EIN Application
              </a>
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 p-4 bg-background border rounded-lg">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-lg">2</div>
          <div className="flex-1">
            <h4 className="font-semibold mb-1">CRITICAL STEP - Don't Skip This!</h4>
            <p className="text-sm text-muted-foreground mb-2">
              When you reach the "Legal Structure" page, you'll see standard options like LLC, Corporation, etc.
            </p>
            <p className="text-sm font-bold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 p-2 rounded mb-2">
              DO NOT select any of those standard options!
            </p>
            <p className="text-sm text-muted-foreground">
              Instead, scroll to the <strong className="text-primary">bottom of the page</strong> and click:
            </p>
            <div className="mt-2 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded">
              <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">
                "View Additional Types, Including Tax-Exempt and Governmental Organizations"
              </p>
            </div>
            <div className="mt-3 rounded-lg overflow-hidden border-4 border-orange-500 shadow-md">
              <img
                src={irsStep1Img}
                alt="IRS Legal Structure page showing the 'View Additional Types' option highlighted at the bottom"
                className="w-full h-auto block"
                data-testid="img-irs-step1"
              />
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3 p-4 bg-background border rounded-lg">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-lg">3</div>
          <div className="flex-1">
            <h4 className="font-semibold mb-1">Select the Correct Entity Type</h4>
            <p className="text-sm text-muted-foreground mb-2">
              After clicking "View Additional Types", select:
            </p>
            <div className="p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded">
              <p className="text-sm font-semibold text-green-900 dark:text-green-100">
                "Other Non-Profit/Tax-Exempt Organizations"
              </p>
            </div>
            <div className="mt-3 rounded-lg overflow-hidden border-4 border-green-500 shadow-md">
              <img
                src={irsStep2Img}
                alt="IRS Additional Types page with 'Other Non-Profit/Tax-Exempt Organizations' highlighted"
                className="w-full h-auto block"
                data-testid="img-irs-step2"
              />
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3 p-4 bg-background border rounded-lg">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-lg">4</div>
          <div className="flex-1">
            <h4 className="font-semibold mb-1">Specify Entity Details</h4>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p><strong>Entity Type:</strong> Unincorporated Association</p>
              <p><strong>Reason for EIN:</strong> Banking purposes</p>
            </div>
            <div className="mt-3 rounded-lg overflow-hidden border-4 border-blue-500 shadow-md">
              <img
                src={irsStep3Img}
                alt="IRS Reason for Applying page with 'Banking purposes' highlighted"
                className="w-full h-auto block"
                data-testid="img-irs-step3"
              />
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3 p-4 bg-background border rounded-lg">
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-green-600 text-white flex items-center justify-center font-bold text-lg">5</div>
          <div className="flex-1">
            <h4 className="font-semibold mb-1">Complete and Submit</h4>
            <p className="text-sm text-muted-foreground mb-2">
              Fill in your clinic information using the pre-filled data above, then submit.
            </p>
            <div className="p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded">
              <p className="text-sm font-semibold text-green-900 dark:text-green-100">
                You'll receive your EIN instantly!
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 p-4 bg-muted/50 border rounded-lg">
        <p className="text-sm text-muted-foreground">
          <strong>Need Help?</strong> Contact Susan Carlton (Tax Professional):
          {" "}<a href="tel:+15854023651" className="text-primary hover:underline">+1 (585) 402-3651</a>
          {" | "}<a href="mailto:susan@carltontax.com" className="text-primary hover:underline">susan@carltontax.com</a>
        </p>
      </div>
    </div>
  );
}

function BankingGuideSection({
  pma,
  formData,
  copiedField,
  copyToClipboard,
  showBankingGuide,
  setShowBankingGuide,
}: {
  pma: Pma;
  formData: FilingFormData;
  copiedField: string | null;
  copyToClipboard: (text: string, field: string) => void;
  showBankingGuide: boolean;
  setShowBankingGuide: (v: boolean) => void;
}) {
  const bankingBringItems = [
    { label: "Your EIN Confirmation Letter (CP 575)", detail: "The letter you received from the IRS" },
    { label: "Articles of Association", detail: "Your PMA's founding document" },
    { label: "Bylaws", detail: "Your PMA's governing rules" },
    { label: "Government-issued photo ID", detail: "Driver's license or passport" },
  ];

  const bankingTalkingPoints = [
    { q: "What type of entity is this?", a: "It's an unincorporated association — a private membership organization." },
    { q: "Is this a nonprofit?", a: "No, it's a private for-profit membership association. We have an EIN and file Form 1120 as a corporation." },
    { q: "Do you have articles of incorporation?", a: "We have Articles of Association — similar concept but for an unincorporated association rather than a corporation." },
    { q: "What does the association do?", a: "We provide private health and wellness services to our members." },
  ];

  return (
    <div className="print:hidden" data-testid="section-banking-guide">
      <button
        onClick={() => setShowBankingGuide(!showBankingGuide)}
        className="w-full flex items-center gap-3 p-4 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-200 hover:bg-green-100 dark:hover:bg-green-950/50 transition-colors text-left"
        data-testid="button-toggle-banking-guide"
      >
        <Landmark className="h-6 w-6 shrink-0" />
        <div className="flex-1">
          <span className="text-base font-semibold block">Opening Your Business Bank Account</span>
          <span className="text-sm text-green-700 dark:text-green-300">What to bring, what to say, and how to handle common bank questions</span>
        </div>
        {showBankingGuide ? <ChevronUp className="h-5 w-5 shrink-0" /> : <ChevronDown className="h-5 w-5 shrink-0" />}
      </button>

      {showBankingGuide && (
        <div className="border border-green-200 dark:border-green-800 border-t-0 rounded-b-lg overflow-hidden">
          <div className="p-4 bg-green-50/30 dark:bg-green-950/10 border-b border-green-100 dark:border-green-900">
            <p className="text-sm text-green-800 dark:text-green-200 font-medium">
              You have every right to open a business bank account. Here's how to make it smooth.
            </p>
          </div>

          <div className="p-5 space-y-6">
            <div>
              <h4 className="font-semibold text-base flex items-center gap-2 mb-3">
                <Briefcase className="h-4 w-4" />
                What to Bring to the Bank
              </h4>
              <div className="grid gap-2">
                {bankingBringItems.map((item, i) => (
                  <div key={i} className="flex items-start gap-3 p-3 bg-muted/30 rounded-lg">
                    <CheckCircle className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-base flex items-center gap-2 mb-3">
                <Info className="h-4 w-4" />
                Common Bank Questions & How to Answer
              </h4>
              <div className="grid gap-3">
                {bankingTalkingPoints.map((item, i) => (
                  <div key={i} className="border rounded-lg p-3 space-y-1">
                    <p className="text-sm font-medium text-muted-foreground">Bank asks: "{item.q}"</p>
                    <div className="flex items-start gap-2">
                      <CheckCircle className="h-3 w-3 text-green-600 mt-1 shrink-0" />
                      <p className="text-sm">{item.a}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <h4 className="font-semibold text-blue-900 dark:text-blue-100 mb-2">Account Setup Details</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <CopyField label="Account Type:" value="Business Checking" field="Account Type" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-account-type" />
                <CopyField label="Entity Type (select or write in):" value="Unincorporated Association" field="Banking Entity Type" copiedField={copiedField} copyToClipboard={copyToClipboard} testId="copy-banking-entity-type" />
                <div>
                  <span className="text-xs text-muted-foreground">If "Unincorporated Association" isn't an option:</span>
                  <p
                    className="font-medium flex items-center gap-1 cursor-pointer hover:text-blue-600"
                    onClick={() => copyToClipboard("Other", "Banking Entity Alt")}
                    data-testid="copy-banking-entity-alt"
                  >
                    Select "Other" and write in: Unincorporated Association
                    {copiedField === "Banking Entity Alt" ? <CheckCircle className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Tax ID / EIN:</span>
                  <p
                    className="font-medium flex items-center gap-1 cursor-pointer hover:text-blue-600"
                    onClick={() => copyToClipboard(pma.ein || "Apply for EIN first", "Banking EIN")}
                    data-testid="copy-banking-ein"
                  >
                    {pma.ein || "Apply for EIN first (see above)"}
                    {copiedField === "Banking EIN" ? <CheckCircle className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


function EinInputWithPreview({
  einValue,
  setEinValue,
  onSave,
  isSaving,
}: {
  einValue: string;
  setEinValue: (value: string) => void;
  onSave: () => void;
  isSaving: boolean;
}) {
  const allDigits = einValue.replace(/\D/g, "");
  const digitCount = allDigits.length;
  const previewDigits = allDigits.slice(0, 9);
  const formattedPreview = previewDigits.length <= 2
    ? previewDigits
    : `${previewDigits.slice(0, 2)}-${previewDigits.slice(2)}`;
  const isValidLength = digitCount === 9;
  const isOverLimit = digitCount > 9;
  const showPreview = einValue.length > 0;
  const previewColorClass = isValidLength
    ? "text-green-600 dark:text-green-400"
    : isOverLimit
      ? "text-destructive"
      : "text-muted-foreground";

  return (
    <>
      <div className="flex gap-2">
        <Input
          id="ein"
          data-testid="input-ein"
          value={einValue}
          onChange={(e) => setEinValue(e.target.value)}
          placeholder="XX-XXXXXXX"
          maxLength={20}
          inputMode="numeric"
        />
        <Button
          onClick={onSave}
          disabled={!isValidLength || isSaving}
          data-testid="button-save-ein"
        >
          {isSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            "Save EIN"
          )}
        </Button>
      </div>
      {showPreview && (
        <div className="flex items-center justify-between text-xs mt-1">
          <span
            className={`font-mono ${previewColorClass}`}
            data-testid="text-ein-preview"
          >
            {formattedPreview || "XX-XXXXXXX"}
          </span>
          <span
            className={previewColorClass}
            data-testid="text-ein-digit-count"
          >
            {isOverLimit
              ? `${digitCount} of 9 digits (too many)`
              : `${digitCount} of 9 digits`}
          </span>
        </div>
      )}
    </>
  );
}
