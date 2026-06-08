import type { Pma } from "@shared/schema";
import type { UseMutationResult } from "@tanstack/react-query";

export interface WizardFormData {
  articlesOfAssociation: string;
  bylaws: string;
  ein: string;
  form8832Filed: boolean;
  form1120Filed: boolean;
}

export interface StepProps {
  pma: Pma;
  formData: WizardFormData;
  setFormData: React.Dispatch<React.SetStateAction<WizardFormData>>;
}

export interface StepConstitutionalProps extends StepProps {
  isGenerating: string | null;
  generateDocumentMutation: UseMutationResult<any, Error, string, unknown>;
  handlePrintDocument: (docType: string, content: string) => void;
}
