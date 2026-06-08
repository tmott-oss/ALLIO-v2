import { useState } from "react";
import { FileText, Download, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type { StepProps } from "./types";

export function StepForm1120({ formData, setFormData }: StepProps) {
  const [showForm1120Example, setShowForm1120Example] = useState(false);

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-lg bg-muted/50 border">
        <h4 className="font-medium mb-2">Form 1120 - U.S. Corporation Income Tax Return</h4>
        <p className="text-sm text-muted-foreground mb-4">
          Once classified as a corporation for tax purposes, the PMA must file Form 1120 annually.
        </p>
        <ul className="list-disc list-inside space-y-1 text-sm text-muted-foreground">
          <li><strong>Income Reporting:</strong> Report all gross receipts, dues, and business income</li>
          <li><strong>Deductions:</strong> Claim standard business expenses related to operations</li>
          <li><strong>Deadline:</strong> Generally due by April 15 for calendar year entities</li>
          <li><strong>Electronic Filing:</strong> Mandatory if filing 10+ returns in a year</li>
        </ul>
      </div>

      <div className="border rounded-lg overflow-hidden">
        <button
          onClick={() => setShowForm1120Example(!showForm1120Example)}
          className="w-full flex items-center justify-between p-4 bg-purple-50 dark:bg-purple-950/30 text-left"
          data-testid="button-toggle-1120-example"
        >
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-purple-600 dark:text-purple-400" />
            <span className="font-medium text-purple-900 dark:text-purple-100">
              View Filled-Out Example (John Doe PMA)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-700">Example</Badge>
            {showForm1120Example ? <EyeOff className="h-4 w-4 text-purple-600 dark:text-purple-400" /> : <Eye className="h-4 w-4 text-purple-600 dark:text-purple-400" />}
          </div>
        </button>
        {showForm1120Example && (
          <div className="p-4 space-y-4 bg-purple-50/50 dark:bg-purple-950/10 border-t" data-testid="section-1120-example">
            <p className="text-sm font-medium text-purple-800 dark:text-purple-200">
              Below is how John Doe would fill out key sections of Form 1120 for his PMA clinic's first tax year:
            </p>
            <div className="space-y-3 text-sm">
              <h5 className="font-semibold text-purple-900 dark:text-purple-100">Header Information</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Name</div>
                  <div className="font-medium" data-testid="text-1120-example-name">Doe Wellness Private Membership Association</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">EIN</div>
                  <div className="font-medium">88-1234567</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Address</div>
                  <div className="font-medium">100 Main Street, Suite 200, Dallas, TX 75201</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Tax Year</div>
                  <div className="font-medium">01/01/2026 - 12/31/2026 (Calendar Year)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Date Incorporated</div>
                  <div className="font-medium">02/01/2026 (Formation Date)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Check Box B - Accounting Method</div>
                  <div className="font-medium">(1) Cash</div>
                </div>
              </div>

              <h5 className="font-semibold text-purple-900 dark:text-purple-100 pt-2">Income Section (Lines 1-11)</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 1a - Gross Receipts / Sales</div>
                  <div className="font-medium">$250,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(All membership dues + service fees collected)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 4 - Dividends (Schedule C)</div>
                  <div className="font-medium">$0</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 5 - Interest</div>
                  <div className="font-medium">$150</div>
                  <div className="text-xs text-muted-foreground mt-1">(Interest from business bank account)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 11 - Total Income</div>
                  <div className="font-medium">$250,150</div>
                </div>
              </div>

              <h5 className="font-semibold text-purple-900 dark:text-purple-100 pt-2">Deductions Section (Lines 12-29)</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 12 - Compensation of Officers</div>
                  <div className="font-medium">$60,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(John Doe - Trustee compensation)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 13 - Salaries and Wages</div>
                  <div className="font-medium">$85,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(Staff, assistants, admin wages)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 16 - Rent</div>
                  <div className="font-medium">$36,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(Office/clinic space: $3,000/month)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 18 - Depreciation (Form 4562)</div>
                  <div className="font-medium">$8,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(Equipment, furniture, technology)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 19 - Depletion</div>
                  <div className="font-medium">$0</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 26 - Other Deductions</div>
                  <div className="font-medium">$22,000</div>
                  <div className="text-xs text-muted-foreground mt-1">(Supplies $8,000 + Insurance $6,000 + Utilities $4,000 + Marketing $4,000)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 27 - Total Deductions</div>
                  <div className="font-medium">$211,000</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 28 - Taxable Income Before NOL</div>
                  <div className="font-medium">$39,150</div>
                  <div className="text-xs text-muted-foreground mt-1">($250,150 - $211,000)</div>
                </div>
              </div>

              <h5 className="font-semibold text-purple-900 dark:text-purple-100 pt-2">Tax and Payments (Lines 30-35)</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 30 - Taxable Income</div>
                  <div className="font-medium">$39,150</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Line 31 - Total Tax (21% corporate rate)</div>
                  <div className="font-medium">$8,222</div>
                  <div className="text-xs text-muted-foreground mt-1">($39,150 x 21% = $8,221.50)</div>
                </div>
              </div>

              <h5 className="font-semibold text-purple-900 dark:text-purple-100 pt-2">Signature Section</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Sign Here - Signature of Officer</div>
                  <div className="font-medium italic">John Doe</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Title</div>
                  <div className="font-medium">Trustee</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Date</div>
                  <div className="font-medium">04/15/2027 (due date for 2026 tax year)</div>
                </div>
                <div className="p-3 rounded-md bg-background border">
                  <div className="text-xs text-muted-foreground mb-1">Paid Preparer (if applicable)</div>
                  <div className="font-medium">Your CPA / Tax Preparer name here</div>
                </div>
              </div>

              <div className="p-3 rounded-md bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800">
                <div className="text-xs font-semibold text-yellow-800 dark:text-yellow-200 mb-1">Important Notes:</div>
                <ul className="list-disc list-inside text-xs text-yellow-700 dark:text-yellow-300 space-y-1">
                  <li>Replace John Doe's info and dollar amounts with your actual PMA financial data</li>
                  <li>Income = all membership dues, service fees, and any other receipts during the tax year</li>
                  <li>You can deduct: rent, salaries, supplies, insurance, utilities, equipment depreciation</li>
                  <li>Attach a copy of your approved Form 8832 to the first year's return</li>
                  <li>Due date: April 15 for calendar year filers (can file extension Form 7004 for 6 more months)</li>
                  <li>We strongly recommend working with a CPA or tax preparer for your first filing</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          id="form1120"
          checked={formData.form1120Filed}
          onChange={(e) => setFormData((prev) => ({ ...prev, form1120Filed: e.target.checked }))}
          className="h-5 w-5 rounded border-gray-300"
          data-testid="checkbox-form1120"
        />
        <Label htmlFor="form1120" className="cursor-pointer">
          I have filed Form 1120 for the current tax year
        </Label>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="gap-2" asChild>
          <a href="https://www.irs.gov/forms-pubs/about-form-1120" target="_blank" rel="noopener noreferrer">
            <FileText className="h-4 w-4" />
            View Form 1120 Instructions
          </a>
        </Button>
        <Button variant="outline" className="gap-2" asChild>
          <a href="https://www.irs.gov/pub/irs-pdf/f1120.pdf" target="_blank" rel="noopener noreferrer">
            <Download className="h-4 w-4" />
            Download Form 1120
          </a>
        </Button>
      </div>
    </div>
  );
}
