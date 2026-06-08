import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FileText, FileCheck, CheckCircle, Shield, Building2,
  AlertCircle, ArrowLeft, ArrowRight, Loader2,
  Copy, Download, Printer, PenLine, Info
} from "lucide-react";
import { US_STATES } from "@/lib/portal-types";
import { printDocument, downloadTextFile, sanitizeFileName } from "@/lib/portal-utils";
import { SusanContact } from "@/components/SusanContact";
import { PortalChatWidget } from "@/components/PortalChatWidget";
import { DocumentSubmissionSection } from "@/components/portal/DocumentSubmissionSection";
import { getPortalHeaders } from "@/lib/portalToken";
import type { PortalState } from "@/hooks/use-portal-state";

interface ExistingPmaPortalProps {
  state: PortalState;
}

export function ExistingPmaPortal({ state }: ExistingPmaPortalProps) {
  const {
    pma, parentPma, formData, updateField, einValue, setEinValue,
    saveEinMutation, saveProgressMutation, toast, generateNetworkAgreementMutation,
    generatedDocs, setGeneratedDocs, isGeneratingNetworkAgreement, copiedField,
    copyToClipboard, pmaId, networkAgreementAccepted, setNetworkAgreementAccepted
  } = state;

  const [regStep, setRegStep] = useState(1);
  const [isAccepting, setIsAccepting] = useState(false);

  if (!pma) return null;

  const safeName = sanitizeFileName(pma.name);

  const handlePrintAgreement = () => {
    const content = generatedDocs.networkAgreement;
    if (!content) return;
    printDocument(`${pma.name} - Network Membership Agreement`, content);
  };

  const handleDownloadAgreement = () => {
    const content = generatedDocs.networkAgreement;
    if (!content) return;
    downloadTextFile(content, `${safeName}_Network_Agreement.txt`);
  };

  const handleAcceptAgreement = async () => {
    setIsAccepting(true);
    try {
      const res = await fetch("/api/portal/accept-network-agreement", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...getPortalHeaders(pmaId || "")
        },
        body: JSON.stringify({
          pmaId: parseInt(pmaId || "0"),
          officerName: formData.principalOfficerName,
          officerTitle: formData.principalOfficerTitle,
          agreedAt: new Date().toISOString(),
        }),
      });
      if (!res.ok) throw new Error("Failed to accept agreement");
      const result = await res.json();
      if (result.updatedContent) {
        setGeneratedDocs((prev) => ({ ...prev, networkAgreement: result.updatedContent }));
      }
      setNetworkAgreementAccepted(true);
      toast({
        title: "Agreement Fully Executed",
        description: `Network Agreement signed by ${formData.principalOfficerName || "Officer"} — both parties have signed.`,
      });
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to accept agreement",
        variant: "destructive",
      });
    } finally {
      setIsAccepting(false);
    }
  };

  return (
    <div className="container mx-auto p-6 max-w-4xl">
      <Card className="mb-6 border-green-500/20 bg-green-50 dark:bg-green-950 print:hidden">
        <CardContent className="py-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <Shield className="h-8 w-8 text-green-700 dark:text-green-300" />
              <div>
                <p className="font-semibold text-green-800 dark:text-green-200">Existing PMA - Network Registration</p>
                <p className="text-sm text-green-700 dark:text-green-300">
                  Register your existing PMA with the Forgotten Formula PMA Network
                </p>
              </div>
            </div>
            <Badge variant="outline" className="text-green-700 border-green-400">Existing PMA</Badge>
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
            <p className="text-muted-foreground">Network Registration Portal</p>
          </div>
        </div>
      </div>

      <Tabs value={`reg-${regStep}`} className="space-y-6">
        <TabsList className="grid w-full grid-cols-3 print:hidden">
          <TabsTrigger value="reg-1" onClick={() => setRegStep(1)}>
            <Building2 className="w-4 h-4 mr-2" />
            PMA Details
          </TabsTrigger>
          <TabsTrigger value="reg-2" onClick={() => setRegStep(2)}>
            <FileText className="w-4 h-4 mr-2" />
            Network Agreement
          </TabsTrigger>
          <TabsTrigger value="reg-3" onClick={() => setRegStep(3)}>
            <FileCheck className="w-4 h-4 mr-2" />
            Compliance
          </TabsTrigger>
        </TabsList>

        <TabsContent value="reg-1">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="w-5 h-5" />
                Register Your Existing PMA
              </CardTitle>
              <CardDescription>
                Since your PMA is already established, we just need your details to register with the network
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3 text-sm text-blue-800 dark:text-blue-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>Your PMA already exists - you only need to register it with the Forgotten Formula PMA network and sign the Network Agreement. You do NOT need to re-file formation documents.</span>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="existingName">Your PMA Legal Name</Label>
                  <Input
                    id="existingName"
                    data-testid="input-existing-pma-name"
                    value={pma.existingPmaName || pma.name}
                    disabled
                    className="bg-muted"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="existingEin">Your PMA's EIN (if you have one)</Label>
                  <div className="flex gap-2">
                    <Input
                      id="existingEin"
                      data-testid="input-existing-ein"
                      value={einValue}
                      onChange={(e) => setEinValue(e.target.value)}
                      placeholder="XX-XXXXXXX"
                      maxLength={10}
                    />
                    {!pma.ein && (
                      <Button
                        onClick={() => saveEinMutation.mutate()}
                        disabled={!einValue || saveEinMutation.isPending}
                        data-testid="button-save-existing-ein"
                      >
                        {saveEinMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save EIN"}
                      </Button>
                    )}
                  </div>
                  {pma.ein && (
                    <p className="text-xs text-green-600 flex items-center gap-1">
                      <CheckCircle className="w-3 h-3" /> EIN saved
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="regAddress">Clinic Address</Label>
                  <Input
                    id="regAddress"
                    data-testid="input-reg-address"
                    value={formData.clinicAddress}
                    onChange={(e) => updateField("clinicAddress", e.target.value)}
                    placeholder="123 Main Street, Suite 100"
                  />
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="regCity">City</Label>
                    <Input
                      id="regCity"
                      data-testid="input-reg-city"
                      value={formData.clinicCity}
                      onChange={(e) => updateField("clinicCity", e.target.value)}
                      placeholder="City"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="regState">State</Label>
                    <Select value={formData.clinicState} onValueChange={(v) => updateField("clinicState", v)}>
                      <SelectTrigger data-testid="select-reg-state"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {US_STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="regZip">ZIP</Label>
                    <Input
                      id="regZip"
                      data-testid="input-reg-zip"
                      value={formData.clinicZip}
                      onChange={(e) => updateField("clinicZip", e.target.value)}
                      placeholder="ZIP"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="regOfficer">Principal Officer Name</Label>
                  <Input
                    id="regOfficer"
                    data-testid="input-reg-officer"
                    value={formData.principalOfficerName}
                    onChange={(e) => updateField("principalOfficerName", e.target.value)}
                    placeholder="Full name of responsible party"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="regPhone">Phone</Label>
                    <Input
                      id="regPhone"
                      data-testid="input-reg-phone"
                      value={formData.principalOfficerPhone}
                      onChange={(e) => updateField("principalOfficerPhone", e.target.value)}
                      placeholder="(555) 123-4567"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="regEmail">Email</Label>
                    <Input
                      id="regEmail"
                      data-testid="input-reg-email"
                      value={formData.principalOfficerEmail}
                      onChange={(e) => updateField("principalOfficerEmail", e.target.value)}
                      placeholder="email@example.com"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <Button onClick={() => { saveProgressMutation.mutate(); setRegStep(2); }} data-testid="button-reg-next-2">
                  Save & Continue
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reg-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Network Membership Agreement
              </CardTitle>
              <CardDescription>
                Sign the affiliate agreement between your clinic and the FFPMA network
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-3 text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">What is the Network Agreement?</p>
                  <p className="mt-1">This agreement establishes your clinic as an affiliate member of the Forgotten Formula PMA network. It formalizes the unified membership structure where a single $10 fee and one contract covers membership in both your clinic PMA and the mother PMA, with access to all FFPMA affiliates nationwide.</p>
                </div>
              </div>

              {parentPma && (
                <div className="border rounded-lg p-4 space-y-3">
                  <h3 className="font-semibold flex items-center gap-2">
                    <Building2 className="w-4 h-4" />
                    Mother PMA Network
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-xs text-muted-foreground">Name</span>
                      <div
                        className="flex items-center gap-2 p-2 rounded bg-muted cursor-pointer hover-elevate"
                        onClick={() => copyToClipboard(parentPma.name, "Mother PMA Name")}
                      >
                        <span className="font-mono text-sm">{parentPma.name}</span>
                        <Copy className="w-3 h-3 text-muted-foreground ml-auto shrink-0" />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs text-muted-foreground">EIN</span>
                      <div
                        className="flex items-center gap-2 p-2 rounded bg-muted cursor-pointer hover-elevate"
                        onClick={() => copyToClipboard(parentPma.ein || "", "Mother PMA EIN")}
                      >
                        <span className="font-mono text-sm">{parentPma.ein}</span>
                        <Copy className="w-3 h-3 text-muted-foreground ml-auto shrink-0" />
                      </div>
                    </div>
                  </div>
                  {(copiedField === "Mother PMA Name" || copiedField === "Mother PMA EIN") && (
                    <p className="text-xs text-green-600 flex items-center gap-1">
                      <CheckCircle className="w-3 h-3" /> {copiedField} copied
                    </p>
                  )}
                </div>
              )}

              {generatedDocs.networkAgreement ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h3 className="font-semibold flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-green-500" />
                      Network Agreement Generated
                    </h3>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={handleDownloadAgreement} data-testid="button-download-agreement">
                        <Download className="w-4 h-4 mr-1" />
                        Download
                      </Button>
                      <Button variant="outline" size="sm" onClick={handlePrintAgreement} data-testid="button-print-agreement">
                        <Printer className="w-4 h-4 mr-1" />
                        Print
                      </Button>
                    </div>
                  </div>
                  <div className="border rounded-lg p-4 max-h-96 overflow-y-auto">
                    <pre className="text-sm whitespace-pre-wrap font-sans">{generatedDocs.networkAgreement}</pre>
                  </div>

                  {networkAgreementAccepted ? (
                    <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-4 flex items-start gap-3">
                      <CheckCircle className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-semibold text-green-800 dark:text-green-200">Agreement Fully Executed</p>
                        <p className="text-sm text-green-700 dark:text-green-300 mt-1">
                          Digitally signed by {formData.principalOfficerName || "Officer"}, {formData.principalOfficerTitle || "Trustee"} — Mother PMA standing approval by Michael Blake, Trustee
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="border rounded-lg p-4 space-y-3">
                      <p className="text-sm text-muted-foreground">
                        By clicking below, you confirm that you have read and agree to the terms of the Network Membership Agreement on behalf of {pma.name}.
                      </p>
                      <Button
                        onClick={handleAcceptAgreement}
                        disabled={isAccepting || !formData.principalOfficerName}
                        data-testid="button-accept-agreement"
                        className="gap-2"
                      >
                        {isAccepting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <PenLine className="w-4 h-4" />
                        )}
                        I Agree & Sign as {formData.principalOfficerName || "(enter officer name above)"}
                      </Button>
                      {!formData.principalOfficerName && (
                        <p className="text-xs text-amber-600">Please enter your officer name in Step 1 before signing.</p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <Button
                  onClick={() => generateNetworkAgreementMutation.mutate()}
                  disabled={isGeneratingNetworkAgreement}
                  data-testid="button-generate-network-agreement"
                  className="gap-2"
                >
                  {isGeneratingNetworkAgreement ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                  Generate Network Agreement
                </Button>
              )}

              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setRegStep(1)} data-testid="button-reg-back-1">
                  <ArrowLeft className="w-4 h-4 mr-2" />
                  Back
                </Button>
                <Button onClick={() => { saveProgressMutation.mutate(); setRegStep(3); }} data-testid="button-reg-next-3">
                  Save & Continue
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reg-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileCheck className="w-5 h-5" />
                Compliance & Tax Filing
              </CardTitle>
              <CardDescription>
                Complete your network registration with Form 8832 filing
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-3 text-sm text-green-800 dark:text-green-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">Since you already have a PMA:</p>
                  <ul className="mt-1 space-y-1 list-disc list-inside">
                    <li>You do NOT need to re-file for a new EIN (unless you don't have one)</li>
                    <li>You DO need to file Form 8832 with YOUR OWN EIN to transition from non-profit to for-profit at 21% flat rate</li>
                    <li>You DO need to file Form 1120 annually as a C-Corporation</li>
                  </ul>
                </div>
              </div>

              <div className="border rounded-lg p-4 space-y-3">
                <h3 className="font-semibold flex items-center gap-2">
                  <Info className="w-4 h-4 text-blue-500" />
                  Form 8832 - Entity Classification Election
                </h3>
                <p className="text-sm text-muted-foreground">
                  File Form 8832 with the IRS using <strong>your clinic's own EIN</strong> to transition from non-profit status to for-profit association at 21% flat rate. 
                  This is your clinic's own document — submit a copy to Forgotten Formula PMA for recordkeeping.
                </p>
                <div className="p-3 bg-muted/50 rounded text-sm text-muted-foreground">
                  <strong>Need help?</strong> Contact Susan Carlton (Tax Professional):
                  {" "}<a href="tel:+15854023651" className="text-primary hover:underline">+1 (585) 402-3651</a>
                  {" | "}<a href="mailto:susan@carltontax.com" className="text-primary hover:underline">susan@carltontax.com</a>
                </div>
              </div>

              <DocumentSubmissionSection pmaId={pma.id} />

              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setRegStep(2)} data-testid="button-reg-back-2">
                  <ArrowLeft className="w-4 h-4 mr-2" />
                  Back
                </Button>
                <Button onClick={() => saveProgressMutation.mutate()} data-testid="button-reg-save">
                  <CheckCircle className="w-4 h-4 mr-2" />
                  Save Progress
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Card className="mt-6 print:hidden">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <Shield className="w-8 h-8 text-primary" />
              <div>
                <p className="font-semibold">Part of Forgotten Formula PMA</p>
                <p className="text-sm text-muted-foreground">
                  Your existing PMA is registering as an affiliate of the parent network
                </p>
              </div>
            </div>
            <Badge variant="secondary">Existing PMA</Badge>
          </div>
        </CardContent>
      </Card>

      <PortalChatWidget pmaId={pma.id} currentStep={regStep} />
    </div>
  );
}
