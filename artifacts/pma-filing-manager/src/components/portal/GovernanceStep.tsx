import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Shield, FileText, ArrowLeft, ArrowRight, Loader2, Upload } from "lucide-react";
import type { PortalState } from "@/hooks/use-portal-state";

interface GovernanceStepProps {
  state: PortalState;
}

export function GovernanceStep({ state }: GovernanceStepProps) {
  const {
    formData, updateField, saveProgressMutation, setCurrentStep,
    documentMode, setDocumentMode, generateDocumentsMutation, isGenerating,
    customArticles, setCustomArticles, customBylaws, setCustomBylaws
  } = state;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="w-5 h-5" />
          Governance Structure
        </CardTitle>
        <CardDescription>
          Define how your PMA will be governed (used for Bylaws)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="membershipRequirements">Membership Requirements</Label>
          <Textarea
            id="membershipRequirements"
            data-testid="input-membership-requirements"
            value={formData.membershipRequirements}
            onChange={(e) => updateField("membershipRequirements", e.target.value)}
            rows={2}
            placeholder="What are the requirements to become a member?"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="governanceStructure">Governance Structure</Label>
          <Textarea
            id="governanceStructure"
            data-testid="input-governance-structure"
            value={formData.governanceStructure}
            onChange={(e) => updateField("governanceStructure", e.target.value)}
            rows={2}
            placeholder="Describe the leadership structure (Board, Officers, etc.)"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="meetingFrequency">Meeting Frequency</Label>
            <Select value={formData.meetingFrequency} onValueChange={(v) => updateField("meetingFrequency", v)}>
              <SelectTrigger data-testid="select-meeting-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Weekly">Weekly</SelectItem>
                <SelectItem value="Monthly">Monthly</SelectItem>
                <SelectItem value="Quarterly">Quarterly</SelectItem>
                <SelectItem value="Annually">Annually</SelectItem>
                <SelectItem value="As Needed">As Needed</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="votingRights">Voting Rights</Label>
            <Select value={formData.votingRights} onValueChange={(v) => updateField("votingRights", v)}>
              <SelectTrigger data-testid="select-voting-rights">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="One vote per member">One vote per member</SelectItem>
                <SelectItem value="Weighted by shares">Weighted by shares</SelectItem>
                <SelectItem value="Board members only">Board members only</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="dissolutionProcess">Dissolution Process</Label>
          <Textarea
            id="dissolutionProcess"
            data-testid="input-dissolution-process"
            value={formData.dissolutionProcess}
            onChange={(e) => updateField("dissolutionProcess", e.target.value)}
            rows={2}
            placeholder="How can the PMA be dissolved?"
          />
        </div>

        <div className="border rounded-lg p-4 space-y-4">
          <Label className="text-base font-semibold">Document Option</Label>
          <div className="grid grid-cols-2 gap-4">
            <div 
              className={`border rounded-lg p-4 cursor-pointer transition-colors ${
                documentMode === "generate" 
                  ? "border-primary bg-primary/5" 
                  : "border-muted hover-elevate"
              }`}
              onClick={() => setDocumentMode("generate")}
              data-testid="option-generate-docs"
            >
              <div className="flex items-center gap-2 mb-2">
                <FileText className="w-5 h-5 text-primary" />
                <span className="font-medium">AI-Generated</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Let our AI create your Articles and Bylaws based on your info
              </p>
            </div>
            <div 
              className={`border rounded-lg p-4 cursor-pointer transition-colors ${
                documentMode === "upload" 
                  ? "border-primary bg-primary/5" 
                  : "border-muted hover-elevate"
              }`}
              onClick={() => setDocumentMode("upload")}
              data-testid="option-upload-docs"
            >
              <div className="flex items-center gap-2 mb-2">
                <Upload className="w-5 h-5 text-primary" />
                <span className="font-medium">Custom / Paste</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Paste in your own Articles and Bylaws
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-between">
          <Button variant="outline" onClick={() => setCurrentStep(2)} data-testid="button-prev-step-3">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          {documentMode === "generate" ? (
            <div className="flex flex-col items-end gap-1">
              <Button 
                onClick={() => { saveProgressMutation.mutate(); generateDocumentsMutation.mutate(); }}
                disabled={isGenerating}
                data-testid="button-generate-docs"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Generating Documents...
                  </>
                ) : (
                  <>
                    Save & Generate Documents
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </>
                )}
              </Button>
              {isGenerating && (
                <p className="text-xs text-muted-foreground" data-testid="text-generating-estimate">
                  This may take up to 60 seconds
                </p>
              )}
            </div>
          ) : (
            <Button 
              onClick={() => setCurrentStep(4)}
              data-testid="button-proceed-upload"
            >
              Proceed to Upload
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
