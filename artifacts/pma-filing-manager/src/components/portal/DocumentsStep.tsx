import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  FileText, Users, Shield, CheckCircle, ArrowLeft, ArrowRight,
  Loader2, Download, Printer, PenLine
} from "lucide-react";
import { printDocument, downloadTextFile, sanitizeFileName } from "@/lib/portal-utils";
import { queryClient } from "@/lib/queryClient";
import { getPortalHeaders } from "@/lib/portalToken";
import type { PortalState } from "@/hooks/use-portal-state";

interface DocumentsStepProps {
  state: PortalState;
}

export function DocumentsStep({ state }: DocumentsStepProps) {
  const {
    pma, formData, generatedDocs, setGeneratedDocs, documentMode,
    setCurrentStep, saveProgressMutation, customArticles, setCustomArticles,
    customBylaws, setCustomBylaws, isGeneratingContract, isGeneratingNetworkAgreement,
    isGeneratingAddendum, generateMemberContractMutation, generateNetworkAgreementMutation,
    generateAddendumMutation, clinicNeedsAddendum, networkAgreementAccepted,
    setNetworkAgreementAccepted, toast, pmaId
  } = state;

  if (!pma) return null;

  const pmaName = pma.name;
  const safeName = sanitizeFileName(pmaName || "PMA");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="w-5 h-5" />
          {documentMode === "generate" ? "Generated Documents" : "Custom Documents"}
        </CardTitle>
        <CardDescription>
          {documentMode === "generate" 
            ? "Review and download your AI-generated Articles of Association and Bylaws"
            : "Paste or enter your existing Articles of Association and Bylaws"
          }
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {documentMode === "generate" ? (
          <>
            {generatedDocs.articles ? (
              <div className="space-y-4">
                <DocumentPreview
                  title="Articles of Association"
                  icon={<FileText className="w-4 h-4" />}
                  content={generatedDocs.articles}
                  downloadName={`${safeName}_Articles_of_Association.txt`}
                  printTitle="Articles of Association"
                  testIdPrefix="articles"
                />

                <DocumentPreview
                  title="Bylaws"
                  icon={<FileText className="w-4 h-4" />}
                  content={generatedDocs.bylaws}
                  downloadName={`${safeName}_Bylaws.txt`}
                  printTitle="Bylaws"
                  testIdPrefix="bylaws"
                />

                <div className="border rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold flex items-center gap-2">
                      <Users className="w-4 h-4" />
                      Member Contract
                    </h3>
                    {generatedDocs.memberContract ? (
                      <Badge variant="outline" className="text-green-600">Ready</Badge>
                    ) : (
                      <Badge variant="secondary">Not Generated</Badge>
                    )}
                  </div>
                  {generatedDocs.memberContract ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button variant="outline" size="sm" onClick={() => downloadTextFile(generatedDocs.memberContract!, `${safeName}_Member_Contract.txt`)} data-testid="button-download-member-contract">
                          <Download className="w-4 h-4 mr-1" /> Download
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => printDocument("Member Contract", generatedDocs.memberContract!)} data-testid="button-print-member-contract">
                          <Printer className="w-4 h-4 mr-1" /> Print
                        </Button>
                      </div>
                      <div className="bg-muted rounded p-4 max-h-64 overflow-y-auto text-sm whitespace-pre-wrap">
                        {generatedDocs.memberContract}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        Generate the Member Contract for all persons joining your divisional PMA. 
                        This contract establishes the unified $10 membership covering both your clinic PMA and the Forgotten Formula PMA network, based on the FFPMA framework.
                      </p>
                      <Button 
                        onClick={() => generateMemberContractMutation.mutate()}
                        disabled={isGeneratingContract}
                        variant="outline"
                        data-testid="button-generate-member-contract"
                      >
                        {isGeneratingContract ? (
                          <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</>
                        ) : (
                          <><Users className="w-4 h-4 mr-2" />Generate Member Contract</>
                        )}
                      </Button>
                    </div>
                  )}
                </div>

                {clinicNeedsAddendum && (
                  <div className="border rounded-lg p-4 border-amber-300 dark:border-amber-700">
                    <div className="flex items-center justify-between mb-3 flex-wrap gap-1">
                      <h3 className="font-semibold flex items-center gap-2">
                        <FileText className="w-4 h-4" />
                        {formData.clinicState || pma?.state} State Addendum
                      </h3>
                      {generatedDocs.stateAddendum ? (
                        <Badge variant="outline" className="text-green-600">Ready</Badge>
                      ) : (
                        <Badge variant="secondary">Required</Badge>
                      )}
                    </div>
                    {generatedDocs.stateAddendum ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Button variant="outline" size="sm" onClick={() => downloadTextFile(generatedDocs.stateAddendum!, `${safeName}_State_Addendum_${sanitizeFileName(formData.clinicState)}.txt`)} data-testid="button-download-state-addendum">
                            <Download className="w-4 h-4 mr-1" /> Download
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => printDocument(`${formData.clinicState} State Addendum`, generatedDocs.stateAddendum!)} data-testid="button-print-state-addendum">
                            <Printer className="w-4 h-4 mr-1" /> Print
                          </Button>
                        </div>
                        <div className="bg-muted rounded p-4 max-h-64 overflow-y-auto text-sm whitespace-pre-wrap">
                          {generatedDocs.stateAddendum}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">
                          {formData.clinicState} requires a state-specific addendum that must be signed alongside the Member Contract.
                          This addendum covers arbitration notice, venue consent, practitioner independence, and liability waiver requirements specific to {formData.clinicState} law.
                        </p>
                        <Button 
                          onClick={() => generateAddendumMutation.mutate()}
                          disabled={isGeneratingAddendum}
                          variant="outline"
                          data-testid="button-generate-state-addendum"
                        >
                          {isGeneratingAddendum ? (
                            <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</>
                          ) : (
                            <><FileText className="w-4 h-4 mr-2" />Generate {formData.clinicState} Addendum</>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <div className="border rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold flex items-center gap-2">
                      <Shield className="w-4 h-4" />
                      Network Membership Agreement
                    </h3>
                    {generatedDocs.networkAgreement ? (
                      <Badge variant="outline" className="text-green-600">AI Generated</Badge>
                    ) : (
                      <Badge variant="secondary">Not Generated</Badge>
                    )}
                  </div>
                  {generatedDocs.networkAgreement ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button variant="outline" size="sm" onClick={() => downloadTextFile(generatedDocs.networkAgreement!, `${safeName}_Network_Agreement.txt`)} data-testid="button-download-network-agreement-std">
                          <Download className="w-4 h-4 mr-1" /> Download
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => printDocument("Network Agreement", generatedDocs.networkAgreement!)} data-testid="button-print-network-agreement-std">
                          <Printer className="w-4 h-4 mr-1" /> Print
                        </Button>
                      </div>
                      <div className="bg-muted rounded p-4 max-h-64 overflow-y-auto text-sm whitespace-pre-wrap">
                        {generatedDocs.networkAgreement}
                      </div>
                      {networkAgreementAccepted ? (
                        <div className="bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg p-3 flex items-start gap-2">
                          <CheckCircle className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-sm font-semibold text-green-800 dark:text-green-200">Agreement Fully Executed</p>
                            <p className="text-xs text-green-700 dark:text-green-300 mt-0.5">
                              Digitally signed by {formData.principalOfficerName || "Officer"} — Mother PMA standing approval by Michael Blake, Trustee
                            </p>
                          </div>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          onClick={async () => {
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
                              queryClient.invalidateQueries({ queryKey: ["/api/pmas", pmaId, "documents"] });
                              toast({ title: "Agreement Fully Executed", description: "Network Agreement signed — both parties have signed." });
                            } catch { toast({ title: "Error", description: "Failed to accept agreement", variant: "destructive" }); }
                          }}
                          disabled={!formData.principalOfficerName}
                          data-testid="button-accept-network-agreement-std"
                          className="gap-2"
                        >
                          <PenLine className="w-4 h-4" />
                          I Agree & Sign as {formData.principalOfficerName || "(enter officer name first)"}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        Generate the Network Membership Agreement - the contract between your clinic 
                        and The Forgotten Formula PMA (Mother PMA) establishing your affiliate relationship, 
                        unified membership structure, and network protections for all members.
                      </p>
                      <Button 
                        onClick={() => generateNetworkAgreementMutation.mutate()}
                        disabled={isGeneratingNetworkAgreement}
                        variant="outline"
                        data-testid="button-generate-network-agreement"
                      >
                        {isGeneratingNetworkAgreement ? (
                          <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Generating...</>
                        ) : (
                          <><Shield className="w-4 h-4 mr-2" />Generate Network Agreement</>
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p className="font-medium">No documents generated yet</p>
                <p className="text-sm mt-1">Go back to Step 3 and click "Save & Generate Documents"</p>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-6">
            <div className="space-y-3">
              <Label htmlFor="customArticles">Articles of Association</Label>
              <Textarea
                id="customArticles"
                data-testid="textarea-custom-articles"
                value={customArticles}
                onChange={(e) => setCustomArticles(e.target.value)}
                className="min-h-[200px] resize-y"
                placeholder="Paste your Articles of Association here..."
              />
            </div>
            <div className="space-y-3">
              <Label htmlFor="customBylaws">Bylaws</Label>
              <Textarea
                id="customBylaws"
                data-testid="textarea-custom-bylaws"
                value={customBylaws}
                onChange={(e) => setCustomBylaws(e.target.value)}
                className="min-h-[200px] resize-y"
                placeholder="Paste your Bylaws here..."
              />
            </div>
          </div>
        )}

        <div className="flex justify-between">
          <Button variant="outline" onClick={() => setCurrentStep(3)} data-testid="button-prev-step-4">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          <Button onClick={() => { saveProgressMutation.mutate(); setCurrentStep(5); }} data-testid="button-next-step-4">
            Continue to EIN Filing
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function DocumentPreview({
  title,
  icon,
  content,
  downloadName,
  printTitle,
  testIdPrefix,
}: {
  title: string;
  icon: React.ReactNode;
  content?: string;
  downloadName: string;
  printTitle: string;
  testIdPrefix: string;
}) {
  if (!content) return null;
  
  return (
    <div className="border rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold flex items-center gap-2">
          {icon}
          {title}
        </h3>
        <Badge variant="outline" className="text-green-600">AI Generated</Badge>
      </div>
      <div className="flex items-center gap-2 flex-wrap mb-3">
        <Button variant="outline" size="sm" onClick={() => downloadTextFile(content, downloadName)} data-testid={`button-download-${testIdPrefix}`}>
          <Download className="w-4 h-4 mr-1" /> Download
        </Button>
        <Button variant="outline" size="sm" onClick={() => printDocument(printTitle, content)} data-testid={`button-print-${testIdPrefix}`}>
          <Printer className="w-4 h-4 mr-1" /> Print
        </Button>
      </div>
      <div className="bg-muted rounded p-4 max-h-64 overflow-y-auto text-sm whitespace-pre-wrap">
        {content}
      </div>
    </div>
  );
}
