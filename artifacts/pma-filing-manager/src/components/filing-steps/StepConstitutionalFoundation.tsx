import { Download, Printer, Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import type { StepConstitutionalProps } from "./types";

export function StepConstitutionalFoundation({
  pma,
  formData,
  setFormData,
  isGenerating,
  generateDocumentMutation,
  handlePrintDocument,
}: StepConstitutionalProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <Label htmlFor="articles">Articles of Association</Label>
          <div className="flex items-center gap-2">
            {formData.articlesOfAssociation && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={() => {
                    const blob = new Blob([formData.articlesOfAssociation], { type: "text/plain" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${pma.name.replace(/\s+/g, "_")}_Articles_of_Association.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  data-testid="button-download-articles"
                >
                  <Download className="h-4 w-4" />
                  Download
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={() => handlePrintDocument("articlesOfAssociation", formData.articlesOfAssociation)}
                  data-testid="button-print-articles"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              onClick={() => generateDocumentMutation.mutate("articlesOfAssociation")}
              disabled={isGenerating === "articlesOfAssociation"}
              data-testid="button-generate-articles"
            >
              {isGenerating === "articlesOfAssociation" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              AI Generate
            </Button>
          </div>
        </div>
        <Textarea
          id="articles"
          placeholder="Enter or generate your Articles of Association..."
          value={formData.articlesOfAssociation}
          onChange={(e) => setFormData((prev) => ({ ...prev, articlesOfAssociation: e.target.value }))}
          className="min-h-[200px] resize-y"
          data-testid="textarea-articles"
        />
        <p className="text-sm text-muted-foreground">
          A written document showing the creation of the association, signed and dated by at least two people.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <Label htmlFor="bylaws">Bylaws</Label>
          <div className="flex items-center gap-2">
            {formData.bylaws && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={() => {
                    const blob = new Blob([formData.bylaws], { type: "text/plain" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${pma.name.replace(/\s+/g, "_")}_Bylaws.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  data-testid="button-download-bylaws"
                >
                  <Download className="h-4 w-4" />
                  Download
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={() => handlePrintDocument("bylaws", formData.bylaws)}
                  data-testid="button-print-bylaws"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              onClick={() => generateDocumentMutation.mutate("bylaws")}
              disabled={isGenerating === "bylaws"}
              data-testid="button-generate-bylaws"
            >
              {isGenerating === "bylaws" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              AI Generate
            </Button>
          </div>
        </div>
        <Textarea
          id="bylaws"
          placeholder="Enter or generate your Bylaws..."
          value={formData.bylaws}
          onChange={(e) => setFormData((prev) => ({ ...prev, bylaws: e.target.value }))}
          className="min-h-[200px] resize-y"
          data-testid="textarea-bylaws"
        />
        <p className="text-sm text-muted-foreground">
          Clearly defined rules governing membership, dues, and private contracts under the right to associate.
        </p>
      </div>
    </div>
  );
}
