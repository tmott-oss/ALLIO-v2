import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2, Shield, AlertCircle, ArrowRight } from "lucide-react";
import { US_STATES } from "@/lib/portal-types";
import type { PortalState } from "@/hooks/use-portal-state";

interface ClinicInfoStepProps {
  state: PortalState;
}

export function ClinicInfoStep({ state }: ClinicInfoStepProps) {
  const { pma, formData, updateField, validateStep1, saveProgressMutation, setCurrentStep } = state;

  if (!pma) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="w-5 h-5" />
          Clinic Information
        </CardTitle>
        <CardDescription>
          Enter your clinic's address and formation details
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-3 text-sm text-blue-800 dark:text-blue-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>This info must match exactly what you file with the IRS. Double-check your address and clinic name.</span>
        </div>

        <div className="space-y-4 border rounded-lg p-4">
          <div className="space-y-2">
            <Label className="text-base font-semibold">Your PMA Name</Label>
            <p className="text-sm text-muted-foreground">
              Your PMA is currently named <span className="font-medium text-foreground">"{pma.name}"</span>. This name will appear on all legal documents.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Would you like to use a different name for your PMA?</Label>
            <Select
              value={formData.wantsDifferentPmaName}
              onValueChange={(v) => {
                updateField("wantsDifferentPmaName", v);
                if (v === "no") {
                  updateField("customPmaName", "");
                }
              }}
            >
              <SelectTrigger data-testid="select-different-pma-name">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="no">No, keep "{pma.name}"</SelectItem>
                <SelectItem value="yes">Yes, I want a different PMA name</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {formData.wantsDifferentPmaName === "yes" && (
            <div className="space-y-2">
              <Label htmlFor="customPmaName">New PMA Name</Label>
              <Input
                id="customPmaName"
                data-testid="input-custom-pma-name"
                value={formData.customPmaName}
                onChange={(e) => updateField("customPmaName", e.target.value)}
                placeholder="e.g., Healing Arts Wellness PMA"
              />
              <p className="text-xs text-muted-foreground">
                This will become your official PMA name on all documents (Articles, Bylaws, Member Contract, and Network Agreement).
              </p>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="clinicAddress">Street Address</Label>
            <Input
              id="clinicAddress"
              data-testid="input-clinic-address"
              value={formData.clinicAddress}
              onChange={(e) => updateField("clinicAddress", e.target.value)}
              placeholder="123 Main Street, Suite 100"
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="clinicCity">City</Label>
              <Input
                id="clinicCity"
                data-testid="input-clinic-city"
                value={formData.clinicCity}
                onChange={(e) => updateField("clinicCity", e.target.value)}
                placeholder="Dallas"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clinicState">State</Label>
              <Select value={formData.clinicState} onValueChange={(v) => updateField("clinicState", v)}>
                <SelectTrigger data-testid="select-clinic-state">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {US_STATES.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clinicZip">ZIP Code</Label>
              <Input
                id="clinicZip"
                data-testid="input-clinic-zip"
                value={formData.clinicZip}
                onChange={(e) => updateField("clinicZip", e.target.value)}
                placeholder="75201"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="formationDate">Formation Date</Label>
            <Input
              id="formationDate"
              type="date"
              data-testid="input-formation-date"
              value={formData.formationDate}
              onChange={(e) => updateField("formationDate", e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="purpose">Purpose of the PMA</Label>
            <Textarea
              id="purpose"
              data-testid="input-purpose"
              value={formData.purpose}
              onChange={(e) => updateField("purpose", e.target.value)}
              rows={3}
              placeholder="Describe the primary purpose of your Private Membership Association"
            />
          </div>
        </div>

        <div className="border-t pt-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2 mb-1">
              <Shield className="w-4 h-4 text-primary" />
              Clinic Profile
            </h3>
            <p className="text-sm text-muted-foreground">
              These questions help us generate your legal documents with language specific to your clinic's focus and services.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="clinicType">What is the primary focus of your clinic?</Label>
            <Select value={formData.clinicType} onValueChange={(v) => updateField("clinicType", v)}>
              <SelectTrigger data-testid="select-clinic-type">
                <SelectValue placeholder="Select your clinic type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Chiropractic">Chiropractic</SelectItem>
                <SelectItem value="Wellness Spa">Wellness Spa</SelectItem>
                <SelectItem value="IV Therapy">IV Therapy</SelectItem>
                <SelectItem value="Functional Medicine">Functional Medicine</SelectItem>
                <SelectItem value="Naturopathic Medicine">Naturopathic Medicine</SelectItem>
                <SelectItem value="Integrative Medicine">Integrative Medicine</SelectItem>
                <SelectItem value="Holistic Health">Holistic Health</SelectItem>
                <SelectItem value="Acupuncture">Acupuncture</SelectItem>
                <SelectItem value="Stem Cell / Regenerative">Stem Cell / Regenerative</SelectItem>
                <SelectItem value="Mental Health / Counseling">Mental Health / Counseling</SelectItem>
                <SelectItem value="Physical Therapy">Physical Therapy</SelectItem>
                <SelectItem value="Nutrition / Dietary">Nutrition / Dietary</SelectItem>
                <SelectItem value="Med Spa / Aesthetics">Med Spa / Aesthetics</SelectItem>
                <SelectItem value="Multi-Specialty">Multi-Specialty</SelectItem>
                <SelectItem value="Other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="clinicServices">What services does your clinic provide to members?</Label>
            <Textarea
              id="clinicServices"
              data-testid="input-clinic-services"
              value={formData.clinicServices}
              onChange={(e) => updateField("clinicServices", e.target.value)}
              rows={3}
              placeholder="e.g., Chiropractic adjustments, nutritional counseling, IV vitamin therapy, pain management, wellness consultations..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="clinicModalities">What modalities or therapies does your clinic specialize in?</Label>
            <Textarea
              id="clinicModalities"
              data-testid="input-clinic-modalities"
              value={formData.clinicModalities}
              onChange={(e) => updateField("clinicModalities", e.target.value)}
              rows={3}
              placeholder="e.g., Spinal decompression, cold laser therapy, herbal protocols, bioidentical hormones, stem cell treatments..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="parentSupport">How does your clinic support the Forgotten Formula PMA network?</Label>
            <Textarea
              id="parentSupport"
              data-testid="input-parent-support"
              value={formData.parentSupport}
              onChange={(e) => updateField("parentSupport", e.target.value)}
              rows={3}
              placeholder="e.g., Providing holistic care to members in our region, educating members on root-cause wellness, expanding access to alternative treatments..."
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => { if (!validateStep1()) return; saveProgressMutation.mutate(); setCurrentStep(2); }} data-testid="button-next-step-1">
            Save & Next: Officer Information
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
