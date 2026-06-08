import { useState } from "react";
import { FileText, Download, Eye, EyeOff, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type { StepProps } from "./types";

export function StepForm8832({ formData, setFormData }: StepProps) {
  const [showForm8832Example, setShowForm8832Example] = useState(false);

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
        <h4 className="font-medium mb-2 text-blue-900 dark:text-blue-100 flex items-center gap-2">
          <Info className="h-5 w-5" />
          Form 8832 - Entity Classification Election
        </h4>
        <p className="text-sm text-blue-800 dark:text-blue-200 mb-4">
          After receiving your EIN, you'll need to file Form 8832 to elect how your PMA will be taxed.
          By default, a multi-member unincorporated association is treated as a partnership. 
          Form 8832 elects to be classified as an association taxable as a corporation.
        </p>
        <div className="space-y-2 text-sm text-blue-900 dark:text-blue-100">
          <p><strong>Purpose:</strong> Elect to be taxed as a corporation (21% flat rate)</p>
          <p><strong>Your EIN:</strong> Use YOUR clinic's own EIN on this form</p>
          <p><strong>Tax Form:</strong> File Form 1120 annually after election</p>
          <p><strong>When:</strong> File within 75 days of PMA formation for it to be effective from inception</p>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden">
        <button
          onClick={() => setShowForm8832Example(!showForm8832Example)}
          className="w-full flex items-center justify-between p-4 bg-green-50 dark:bg-green-950/30 text-left"
          data-testid="button-toggle-8832-example"
        >
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-green-600 dark:text-green-400" />
            <span className="font-medium text-green-900 dark:text-green-100">
              View Filled-Out Example (John Doe PMA)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-green-700 dark:text-green-300 border-green-300 dark:border-green-700">Example</Badge>
            {showForm8832Example ? <EyeOff className="h-4 w-4 text-green-600 dark:text-green-400" /> : <Eye className="h-4 w-4 text-green-600 dark:text-green-400" />}
          </div>
        </button>
        {showForm8832Example && (
          <div className="p-4 space-y-4 bg-green-50/50 dark:bg-green-950/10 border-t" data-testid="section-8832-example">
            <p className="text-sm font-medium text-green-800 dark:text-green-200">
              Below is how John Doe would fill out Form 8832 for his PMA clinic to elect corporation tax status:
            </p>
            <div className="space-y-3 text-sm">
              <h5 className="font-semibold text-green-900 dark:text-green-100">Part I - Election Information</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 1 - Type of Election (Check one)</div>
                  <div className="font-medium" data-testid="text-8832-example-election">
                    1a. A domestic eligible entity electing to be classified as an association taxable as a corporation
                  </div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 2 - Name of Eligible Entity</div>
                  <div className="font-medium">Doe Wellness Private Membership Association</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 3 - EIN (Your Clinic's Own EIN)</div>
                  <div className="font-medium">88-1234567</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 4 - Address</div>
                  <div className="font-medium">100 Main Street, Suite 200, Dallas, TX 75201</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 5 - Election Effective Date</div>
                  <div className="font-medium">02/01/2026 (same as formation date or later)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 6 - Name and Title of Contact</div>
                  <div className="font-medium">John Doe, Trustee</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 7 - Contact Phone</div>
                  <div className="font-medium">(214) 555-0100</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 8 - Has the entity applied for an EIN?</div>
                  <div className="font-medium">Yes</div>
                </div>
              </div>

              <h5 className="font-semibold text-green-900 dark:text-green-100 pt-2">Part II - Late Election Relief (Skip if filing on time)</h5>
              <div className="p-3 rounded-md bg-background border">
                <div className="text-xs text-muted-foreground mb-1">Line 9-11</div>
                <div className="font-medium">Leave blank if filing within 75 days of formation date or start of tax year</div>
              </div>

              <h5 className="font-semibold text-green-900 dark:text-green-100 pt-2">Consent Statement and Signature</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Signature</div>
                  <div className="font-medium italic">John Doe</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Title</div>
                  <div className="font-medium">Trustee</div>
                </div>
                <div className="p-3 rounded-md bg-background border md:col-span-2">
                  <div className="text-xs text-muted-foreground mb-1">Date</div>
                  <div className="font-medium">02/15/2026</div>
                </div>
              </div>

              <div className="p-3 rounded-md bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800">
                <div className="text-xs font-semibold text-yellow-800 dark:text-yellow-200 mb-1">Important Notes:</div>
                <ul className="list-disc list-inside text-xs text-yellow-700 dark:text-yellow-300 space-y-1">
                  <li>Replace John Doe's info with your actual name, EIN, and address</li>
                  <li>Use YOUR clinic's own EIN on this form &mdash; this is your clinic's document</li>
                  <li>The election effective date should be your PMA formation date or the start of a tax year</li>
                  <li>File within 75 days of your formation date to avoid needing late election relief</li>
                  <li>Mail to: Internal Revenue Service, Ogden, UT 84201-0023</li>
                  <li>Keep a copy for your records and attach one to your first Form 1120</li>
                  <li>Submit a copy to Forgotten Formula PMA for network recordkeeping</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
        <div className="flex items-center gap-3 mb-3">
          <input
            type="checkbox"
            id="clinicEinConfirm"
            checked={formData.form8832Filed}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, form8832Filed: e.target.checked }));
            }}
            className="h-5 w-5 rounded border-blue-400"
            data-testid="checkbox-form8832"
          />
          <Label htmlFor="clinicEinConfirm" className="cursor-pointer text-blue-800 dark:text-blue-200 font-medium">
            I confirm: Form 8832 has been filed with my clinic's own EIN
          </Label>
        </div>
      </div>

      <div className="p-3 rounded-md bg-muted/50 border">
        <p className="text-sm text-muted-foreground">
          <strong>Need help with Form 8832 or Form 1120?</strong> Contact Susan Carlton (Tax Professional):
          {" "}<a href="tel:+15854023651" className="text-primary hover:underline">+1 (585) 402-3651</a>
          {" | "}<a href="mailto:susan@carltontax.com" className="text-primary hover:underline">susan@carltontax.com</a>
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="gap-2" asChild>
          <a href="https://www.irs.gov/forms-pubs/about-form-8832" target="_blank" rel="noopener noreferrer">
            <FileText className="h-4 w-4" />
            View Form 8832 Instructions
          </a>
        </Button>
        <Button variant="outline" className="gap-2" asChild>
          <a href="https://www.irs.gov/pub/irs-pdf/f8832.pdf" target="_blank" rel="noopener noreferrer">
            <Download className="h-4 w-4" />
            Download Form 8832
          </a>
        </Button>
      </div>
    </div>
  );
}
