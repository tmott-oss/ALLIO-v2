import { useState } from "react";
import { FileText, Eye, EyeOff, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { StepProps } from "./types";
import irsStep1Img from "@assets/irs-step1-legal-structure.png";
import irsStep2Img from "@assets/irs-step2-additional-types.png";
import irsStep3Img from "@assets/irs-step3-banking-purposes.png";

export function StepObtainEin({ formData, setFormData }: StepProps) {
  const [showEinExample, setShowEinExample] = useState(false);

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-lg bg-muted/50 border">
        <h4 className="font-medium mb-2">How to Apply for an EIN (SS-4 Application)</h4>
        <div className="bg-orange-50 dark:bg-orange-950/30 border-l-4 border-orange-500 p-3 mb-3">
          <p className="text-sm font-semibold text-orange-900 dark:text-orange-100 flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            The "Unincorporated Association" option is HIDDEN on the IRS form. Follow these exact steps:
          </p>
        </div>
        <ol className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
          <li>Visit <a href="https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online" target="_blank" rel="noopener noreferrer" className="text-primary underline">IRS.gov EIN Online Application</a></li>
          <li>On the "Legal Structure" page, <strong className="text-orange-600 dark:text-orange-400">DO NOT select LLC, Corporation, etc.</strong> Scroll to the <strong>bottom</strong> and select <strong>"View Additional Types, Including Tax-Exempt and Governmental Organizations"</strong></li>
        </ol>
        <div className="mt-3 mb-3 rounded-lg overflow-hidden border-4 border-orange-500 shadow-md">
          <img
            src={irsStep1Img}
            alt="IRS Legal Structure page showing the 'View Additional Types' option highlighted at the bottom"
            className="w-full h-auto block"
            data-testid="img-wizard-irs-step1"
          />
        </div>
        <ol start={3} className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
          <li>On the "Additional Types" page, select <strong>"Other Non-Profit/Tax-Exempt Organizations"</strong></li>
        </ol>
        <div className="mt-3 mb-3 rounded-lg overflow-hidden border-4 border-green-500 shadow-md">
          <img
            src={irsStep2Img}
            alt="IRS Additional Types page with 'Other Non-Profit/Tax-Exempt Organizations' highlighted"
            className="w-full h-auto block"
            data-testid="img-wizard-irs-step2"
          />
        </div>
        <ol start={4} className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
          <li>When asked to specify, type in <strong>"Unincorporated Association"</strong></li>
          <li>For reason for applying, select <strong>"Banking purposes"</strong></li>
        </ol>
        <div className="mt-3 mb-3 rounded-lg overflow-hidden border-4 border-blue-500 shadow-md">
          <img
            src={irsStep3Img}
            alt="IRS Reason for Applying page with 'Banking purposes' highlighted"
            className="w-full h-auto block"
            data-testid="img-wizard-irs-step3"
          />
        </div>
        <ol start={6} className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
          <li>Complete the rest with your PMA details (see example below)</li>
          <li>You will receive your EIN instantly online</li>
          <li>Save/print your CP 575 confirmation letter</li>
          <li>Enter your assigned EIN below once received</li>
        </ol>
        <div className="mt-3 p-3 rounded-md bg-primary/5 border border-primary/20">
          <p className="text-xs font-semibold text-primary mb-1">Why these answers matter:</p>
          <ul className="list-disc list-inside text-xs text-muted-foreground space-y-1">
            <li><strong>"Unincorporated Association"</strong> is the correct entity type for a Private Membership Association</li>
            <li><strong>"Banking purposes"</strong> is the cleanest reason &mdash; you need the EIN to open a bank account for the PMA</li>
            <li>Applying under "Non-Profit/Tax-Exempt" initially classifies you as non-profit. You then file <strong>Form 8832</strong> to transition to a <strong>for-profit unincorporated private association</strong> taxable under the federal corporate tax code at <strong>21% flat rate (Form 1120)</strong></li>
            <li>This keeps each clinic under constitutional protection <strong>without exposing the Mother PMA to the IRS</strong></li>
          </ul>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden">
        <button
          onClick={() => setShowEinExample(!showEinExample)}
          className="w-full flex items-center justify-between p-4 bg-blue-50 dark:bg-blue-950/30 text-left"
          data-testid="button-toggle-ein-example"
        >
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <span className="font-medium text-blue-900 dark:text-blue-100">
              View Filled-Out Example (John Doe PMA)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700">Example</Badge>
            {showEinExample ? <EyeOff className="h-4 w-4 text-blue-600 dark:text-blue-400" /> : <Eye className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
          </div>
        </button>
        {showEinExample && (
          <div className="p-4 space-y-4 bg-blue-50/50 dark:bg-blue-950/10 border-t" data-testid="section-ein-example">
            <p className="text-sm font-medium text-blue-800 dark:text-blue-200">
              Below is how John Doe would fill out the IRS online EIN application (Form SS-4) for his PMA clinic:
            </p>
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Legal Name of Entity</div>
                  <div className="font-medium" data-testid="text-ein-example-name">Doe Wellness Private Membership Association</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Trade Name / DBA (if different)</div>
                  <div className="font-medium">Doe Wellness PMA</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Responsible Party (Line 7a)</div>
                  <div className="font-medium">John Doe</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Responsible Party SSN (Line 7b)</div>
                  <div className="font-medium">123-45-6789</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Mailing Address (Line 4a-4b)</div>
                  <div className="font-medium">100 Main Street, Suite 200</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">City, State, ZIP (Line 4c)</div>
                  <div className="font-medium">Dallas, Texas 75201</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Type of Entity (Line 9a)</div>
                  <div className="font-medium">Other &rarr; "Unincorporated Association"</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">State Where Organized (Line 9b)</div>
                  <div className="font-medium">Texas</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Reason for Applying (Line 10)</div>
                  <div className="font-medium">Banking purposes</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Date Business Started (Line 11)</div>
                  <div className="font-medium">02/01/2026</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Closing Month of Accounting Year (Line 12)</div>
                  <div className="font-medium">December</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Principal Activity (Line 16)</div>
                  <div className="font-medium">Health services - Private membership wellness</div>
                </div>
                <div className="p-3 rounded-md bg-background border md:col-span-2">
                  <div className="text-xs text-muted-foreground mb-1">Principal Product or Service (Line 17)</div>
                  <div className="font-medium">Private membership health and wellness services under constitutional protections</div>
                </div>
              </div>
              <div className="p-3 rounded-md bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800">
                <div className="text-xs font-semibold text-yellow-800 dark:text-yellow-200 mb-1">Important Notes:</div>
                <ul className="list-disc list-inside text-xs text-yellow-700 dark:text-yellow-300 space-y-1">
                  <li>Replace "John Doe" with your actual name and SSN</li>
                  <li>Replace the address with your actual clinic address</li>
                  <li>Entity Type: Select <strong>"View Additional Types"</strong> &rarr; <strong>"Other Non-Profit/Tax-Exempt Organizations"</strong> &rarr; specify <strong>"Unincorporated Association"</strong></li>
                  <li>Reason for Applying: Select <strong>"Banking purposes"</strong> &mdash; you need the EIN to open a bank account for the association</li>
                  <li>You will receive your EIN number instantly at the end of the online application</li>
                  <li>Save and print the CP 575 confirmation letter</li>
                  <li>After EIN: File Form 8832 with YOUR OWN EIN to transition from non-profit to for-profit at 21% flat rate &rarr; then file Form 1120 (corporate tax return)</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <Label htmlFor="ein">EIN (Employer Identification Number)</Label>
        <Input
          id="ein"
          placeholder="XX-XXXXXXX"
          value={formData.ein}
          onChange={(e) => setFormData((prev) => ({ ...prev, ein: e.target.value }))}
          data-testid="input-ein"
        />
        <p className="text-sm text-muted-foreground">
          Enter your EIN in the format XX-XXXXXXX (e.g., 12-3456789)
        </p>
      </div>

      <Button variant="outline" className="gap-2" asChild>
        <a href="https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online" target="_blank" rel="noopener noreferrer">
          <FileText className="h-4 w-4" />
          Apply for EIN at IRS.gov
        </a>
      </Button>
    </div>
  );
}
