import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { User, Lock, AlertTriangle, ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import type { PortalState } from "@/hooks/use-portal-state";

interface OfficersStepProps {
  state: PortalState;
}

export function OfficersStep({ state }: OfficersStepProps) {
  const {
    formData, updateField, validateStep2, saveProgressMutation,
    setCurrentStep, showBoardWarning, setShowBoardWarning
  } = state;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <User className="w-5 h-5" />
          Principal Officer Information
        </CardTitle>
        <CardDescription>
          This person will be the responsible party for EIN application
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-600 mt-0.5" />
            <div>
              <p className="font-medium text-amber-800 dark:text-amber-200">SSN Required for EIN Filing</p>
              <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                The IRS requires the Social Security Number of the responsible party to issue an EIN. 
                This information is used only for your reference when completing the EIN application 
                and is <strong>not stored</strong> on our servers for your security.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="principalOfficerName">Full Legal Name</Label>
            <Input
              id="principalOfficerName"
              data-testid="input-officer-name"
              value={formData.principalOfficerName}
              onChange={(e) => updateField("principalOfficerName", e.target.value)}
              placeholder="Dr. John Smith"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="principalOfficerTitle">Title</Label>
            <Select value={formData.principalOfficerTitle} onValueChange={(v) => updateField("principalOfficerTitle", v)}>
              <SelectTrigger data-testid="select-officer-title">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Trustee">Trustee</SelectItem>
                <SelectItem value="1st Trustee">1st Trustee</SelectItem>
                <SelectItem value="2nd Trustee">2nd Trustee</SelectItem>
                <SelectItem value="3rd Trustee">3rd Trustee</SelectItem>
                <SelectItem value="Secretary">Secretary</SelectItem>
                <SelectItem value="Treasurer">Treasurer</SelectItem>
                <SelectItem value="President">President</SelectItem>
                <SelectItem value="Vice President">Vice President</SelectItem>
                <SelectItem value="Director">Director</SelectItem>
                <SelectItem value="Managing Member">Managing Member</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="principalOfficerSSN">Social Security Number</Label>
          <Input
            id="principalOfficerSSN"
            type="password"
            data-testid="input-officer-ssn"
            value={formData.principalOfficerSSN}
            onChange={(e) => updateField("principalOfficerSSN", e.target.value)}
            placeholder="XXX-XX-XXXX"
            maxLength={11}
          />
          <p className="text-xs text-muted-foreground">Required for EIN application (Form SS-4)</p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="principalOfficerPhone">Phone Number</Label>
            <Input
              id="principalOfficerPhone"
              data-testid="input-officer-phone"
              value={formData.principalOfficerPhone}
              onChange={(e) => updateField("principalOfficerPhone", e.target.value)}
              placeholder="(555) 123-4567"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="principalOfficerEmail">Email Address</Label>
            <Input
              id="principalOfficerEmail"
              type="email"
              data-testid="input-officer-email"
              value={formData.principalOfficerEmail}
              onChange={(e) => updateField("principalOfficerEmail", e.target.value)}
              placeholder="doctor@clinic.com"
            />
          </div>
        </div>

        <div className="border-t pt-6 mt-6">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <div>
              <h3 className="font-semibold text-base">Additional Board Officers</h3>
              <p className="text-sm text-muted-foreground">
                Add other officers for your Board of Trustees (1st Trustee, 2nd Trustee, Secretary, Treasurer, etc.)
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              data-testid="button-add-officer"
              onClick={() => {
                const updated = [...formData.additionalOfficers, { name: "", title: "1st Trustee", phone: "", email: "" }];
                updateField("additionalOfficers", updated);
              }}
            >
              <Plus className="w-4 h-4 mr-1" />
              Add Officer
            </Button>
          </div>

          {formData.additionalOfficers.length === 0 && (
            <div className="text-center py-4 text-sm text-muted-foreground border border-dashed rounded-md">
              No additional officers added yet. Your governance structure typically includes a 1st Trustee, 2nd Trustee, Secretary, and Treasurer.
            </div>
          )}

          {formData.additionalOfficers.map((officer, index) => (
            <div key={index} className="border rounded-md p-4 mb-3 space-y-3" data-testid={`officer-card-${index}`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-sm font-medium text-muted-foreground">Officer #{index + 2}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  data-testid={`button-remove-officer-${index}`}
                  onClick={() => {
                    const updated = formData.additionalOfficers.filter((_, i) => i !== index);
                    updateField("additionalOfficers", updated);
                  }}
                >
                  <Trash2 className="w-4 h-4 text-destructive" />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Full Legal Name</Label>
                  <Input
                    data-testid={`input-addl-officer-name-${index}`}
                    value={officer.name}
                    onChange={(e) => {
                      const updated = [...formData.additionalOfficers];
                      updated[index] = { ...updated[index], name: e.target.value };
                      updateField("additionalOfficers", updated);
                    }}
                    placeholder="Full legal name"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Title</Label>
                  <Select
                    value={officer.title}
                    onValueChange={(v) => {
                      const updated = [...formData.additionalOfficers];
                      updated[index] = { ...updated[index], title: v };
                      updateField("additionalOfficers", updated);
                    }}
                  >
                    <SelectTrigger data-testid={`select-addl-officer-title-${index}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1st Trustee">1st Trustee</SelectItem>
                      <SelectItem value="2nd Trustee">2nd Trustee</SelectItem>
                      <SelectItem value="3rd Trustee">3rd Trustee</SelectItem>
                      <SelectItem value="Secretary">Secretary</SelectItem>
                      <SelectItem value="Treasurer">Treasurer</SelectItem>
                      <SelectItem value="President">President</SelectItem>
                      <SelectItem value="Vice President">Vice President</SelectItem>
                      <SelectItem value="Director">Director</SelectItem>
                      <SelectItem value="Managing Member">Managing Member</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Phone</Label>
                  <Input
                    data-testid={`input-addl-officer-phone-${index}`}
                    value={officer.phone}
                    onChange={(e) => {
                      const updated = [...formData.additionalOfficers];
                      updated[index] = { ...updated[index], phone: e.target.value };
                      updateField("additionalOfficers", updated);
                    }}
                    placeholder="(555) 123-4567"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    data-testid={`input-addl-officer-email-${index}`}
                    value={officer.email}
                    onChange={(e) => {
                      const updated = [...formData.additionalOfficers];
                      updated[index] = { ...updated[index], email: e.target.value };
                      updateField("additionalOfficers", updated);
                    }}
                    placeholder="email@example.com"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {showBoardWarning && (
          <div className="bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4 space-y-3" data-testid="board-warning-banner">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-yellow-800 dark:text-yellow-200">Board Structure Recommendation</p>
                <p className="text-sm text-yellow-700 dark:text-yellow-300 mt-1">
                  Your board is missing {(() => {
                    const titles = (formData.additionalOfficers || []).map(o => o.title);
                    const missing: string[] = [];
                    if (!titles.includes("Secretary")) missing.push("a Secretary");
                    if (!titles.includes("Treasurer")) missing.push("a Treasurer");
                    return missing.join(" and ");
                  })()}. While not strictly required, having at least a Trustee, Secretary, and Treasurer strengthens your PMA's credibility and governance — especially for IRS filings like Form 8832.
                </p>
                <p className="text-sm text-yellow-700 dark:text-yellow-300 mt-2">
                  You can absolutely continue without them if your clinic only has one officer right now. You can always add more board members later.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowBoardWarning(false)} data-testid="button-board-warning-go-back">
                Go Back & Add Officers
              </Button>
              <Button size="sm" onClick={() => { setShowBoardWarning(false); saveProgressMutation.mutate(); setCurrentStep(3); }} data-testid="button-board-warning-continue">
                Continue Anyway
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        <div className="flex justify-between">
          <Button variant="outline" onClick={() => setCurrentStep(1)} data-testid="button-prev-step-2">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back
          </Button>
          <Button onClick={() => {
            if (!validateStep2()) return;
            const filledOfficers = (formData.additionalOfficers || []).filter(o => o.name && o.name.trim());
            const filledTitles = filledOfficers.map(o => o.title);
            const hasSecretary = filledTitles.includes("Secretary");
            const hasTreasurer = filledTitles.includes("Treasurer");
            if (!hasSecretary || !hasTreasurer) {
              setShowBoardWarning(true);
              return;
            }
            setShowBoardWarning(false);
            saveProgressMutation.mutate();
            setCurrentStep(3);
          }} data-testid="button-next-step-2">
            Save & Next: Governance
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
