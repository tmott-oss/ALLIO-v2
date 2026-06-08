import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getPortalHeaders, hasPortalToken, setPortalToken, readInviteFromUrl, getPortalInvite, setPortalInvite } from "@/lib/portalToken";
import type { Pma, PmaMember, FilingStep } from "@shared/schema";
import type { FilingFormData, GeneratedDocs } from "@/lib/portal-types";
import { DEFAULT_FORM_DATA, ADDENDUM_STATES, asString } from "@/lib/portal-types";

export function usePortalState(pmaId: string | undefined) {
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState<FilingFormData>({ ...DEFAULT_FORM_DATA });
  const [generatedDocs, setGeneratedDocs] = useState<GeneratedDocs>({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [isGeneratingContract, setIsGeneratingContract] = useState(false);
  const [isGeneratingNetworkAgreement, setIsGeneratingNetworkAgreement] = useState(false);
  const [isGeneratingAddendum, setIsGeneratingAddendum] = useState(false);
  const [einValue, setEinValue] = useState("");
  const [documentMode, setDocumentMode] = useState<"generate" | "upload">("generate");
  const [customArticles, setCustomArticles] = useState("");
  const [customBylaws, setCustomBylaws] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [networkAgreementAccepted, setNetworkAgreementAccepted] = useState(false);
  const [showBoardWarning, setShowBoardWarning] = useState(false);
  const [showEditHelp, setShowEditHelp] = useState(false);
  const [showBankingGuide, setShowBankingGuide] = useState(false);

  useEffect(() => {
    if (!pmaId || hasPortalToken(pmaId)) return;
    // Only mint a token if the visitor can prove legitimate access via an
    // invite signature — either fresh from the URL or previously stored.
    const fromUrl = readInviteFromUrl();
    if (fromUrl) setPortalInvite(pmaId, fromUrl);
    const invite = fromUrl || getPortalInvite(pmaId);
    if (!invite) return;
    fetch(`/api/portal/${pmaId}/token?invite=${encodeURIComponent(invite)}`)
      .then(async r => {
        if (r.ok) return r.json();
        if (r.status === 429) {
          toast({
            title: "Too Many Requests",
            description: "Your network has requested portal access too many times in a short window. Please wait a few minutes and refresh.",
            variant: "destructive",
          });
        }
        return null;
      })
      .then(data => {
        if (data?.token) setPortalToken(pmaId, data.token);
      })
      .catch(() => {});
  }, [pmaId, toast]);

  const { data: portalBundle, isLoading: pmaLoading } = useQuery<{
    pma: Pma;
    members: PmaMember[];
    filingSteps: FilingStep[];
  }>({
    queryKey: ["/api/portal", pmaId],
    enabled: !!pmaId,
    queryFn: async () => {
      const res = await fetch(`/api/portal/${pmaId}`, {
        credentials: "include",
        headers: getPortalHeaders(pmaId || ""),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
  });
  const pma = portalBundle?.pma;

  useEffect(() => {
    if (pma?.ein) {
      setEinValue(pma.ein);
    }
  }, [pma?.ein]);

  useEffect(() => {
    if (pma) {
      const saved = pma.portalFormData as (FilingFormData & { _currentStep?: number; networkAgreementAccepted?: boolean }) | null;
      if (saved && typeof saved === "object") {
        const { _currentStep, networkAgreementAccepted: savedAccepted, ...formFields } = saved;
        if (!Array.isArray(formFields.additionalOfficers)) {
          formFields.additionalOfficers = [];
        }
        setFormData(prev => ({ ...prev, ...formFields }));
        if (_currentStep && _currentStep >= 1 && _currentStep <= 5) {
          setCurrentStep(_currentStep);
        }
        if (savedAccepted) {
          setNetworkAgreementAccepted(true);
        }
      } else {
        setFormData(prev => ({
          ...prev,
          ...(pma.state ? { clinicState: pma.state } : {}),
          ...(pma.city ? { clinicCity: pma.city } : {}),
          ...(pma.clinicType ? { clinicType: pma.clinicType } : {}),
          ...(pma.clinicServices ? { clinicServices: pma.clinicServices } : {}),
          ...(pma.clinicModalities ? { clinicModalities: pma.clinicModalities } : {}),
          ...(pma.parentSupport ? { parentSupport: pma.parentSupport } : {}),
        }));
      }
    }
  }, [pma]);

  useEffect(() => {
    if (pma && pmaId) {
      const existingArticles = asString(pma.articlesOfAssociation);
      const existingBylaws = asString(pma.bylaws);

      if (existingArticles || existingBylaws) {
        setGeneratedDocs(prev => ({
          ...prev,
          ...(existingArticles ? { articles: existingArticles } : {}),
          ...(existingBylaws ? { bylaws: existingBylaws } : {}),
        }));
      }

      fetch(`/api/portal/${pmaId}/documents`, { headers: getPortalHeaders(pmaId || "") })
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (data) {
            setGeneratedDocs(prev => ({
              ...prev,
              ...(data.articles && !prev.articles ? { articles: data.articles } : {}),
              ...(data.bylaws && !prev.bylaws ? { bylaws: data.bylaws } : {}),
              ...(data.memberContract ? { memberContract: data.memberContract } : {}),
              ...(data.networkAgreement ? { networkAgreement: data.networkAgreement } : {}),
              ...(data.stateAddendum ? { stateAddendum: data.stateAddendum } : {}),
            }));
          }
        })
        .catch(() => {});
    }
  }, [pma, pmaId]);

  const validateStep1 = (): boolean => {
    const missing: string[] = [];
    if (!formData.clinicAddress.trim()) missing.push("Clinic Address");
    if (!formData.clinicCity.trim()) missing.push("City");
    if (!formData.clinicState) missing.push("State");
    if (!formData.clinicZip.trim()) missing.push("ZIP Code");
    if (missing.length > 0) {
      toast({ title: "Required Fields Missing", description: `Please fill in: ${missing.join(", ")}`, variant: "destructive" });
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    const missing: string[] = [];
    if (!formData.principalOfficerName.trim()) missing.push("Officer Name");
    if (!formData.principalOfficerTitle.trim()) missing.push("Officer Title");
    if (!formData.principalOfficerPhone.trim()) missing.push("Phone Number");
    if (!formData.principalOfficerEmail.trim()) missing.push("Email Address");
    if (missing.length > 0) {
      toast({ title: "Required Fields Missing", description: `Please fill in: ${missing.join(", ")}`, variant: "destructive" });
      return false;
    }
    return true;
  };

  const saveEinMutation = useMutation({
    mutationFn: async () => {
      const cleanedEin = einValue.trim();
      const response = await apiRequest("POST", "/api/portal/save-ein", {
        pmaId: parseInt(pmaId || "0"),
        ein: cleanedEin
      }, getPortalHeaders(pmaId || ""));
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "EIN Saved", description: "Your EIN has been saved and filing status updated" });
      queryClient.invalidateQueries({ queryKey: ["/api/portal", pmaId] });
    },
    onError: (error: Error) => {
      let description = "Please double-check and try again.";
      const raw = error?.message || "";
      const jsonStart = raw.indexOf("{");
      if (jsonStart >= 0) {
        try {
          const parsed = JSON.parse(raw.slice(jsonStart));
          if (parsed?.error && typeof parsed.error === "string") {
            description = parsed.error;
          }
        } catch {
          description = raw;
        }
      } else if (raw) {
        description = raw;
      }
      toast({
        title: "Couldn't save EIN",
        description,
        variant: "destructive"
      });
    },
  });

  const markDocumentsFiledMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/portal/mark-documents-filed", {
        pmaId: parseInt(pmaId || "0"),
      }, getPortalHeaders(pmaId || ""));
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Documents Marked as Filed", description: "Your filing status has been updated" });
      queryClient.invalidateQueries({ queryKey: ["/api/portal", pmaId] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update filing status", variant: "destructive" });
    },
  });

  const { data: parentBundle } = useQuery<{ pma: Pma }>({
    queryKey: ["/api/portal", pma?.parentId],
    enabled: !!pma?.parentId,
    queryFn: async () => {
      const parentId = pma?.parentId;
      const res = await fetch(`/api/portal/${parentId}`, {
        credentials: "include",
        headers: getPortalHeaders(String(parentId || "")),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
  });
  const parentPma = parentBundle?.pma;
  const members = portalBundle?.members ?? [];
  const filingSteps = portalBundle?.filingSteps ?? [];

  const updateField = <K extends keyof FilingFormData>(field: K, value: FilingFormData[K]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const generateDocumentsMutation = useMutation({
    mutationFn: async () => {
      setIsGenerating(true);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 180000);
      try {
        const res = await fetch("/api/portal/generate-documents", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            ...getPortalHeaders(pmaId || "")
          },
          body: JSON.stringify({ pmaId: parseInt(pmaId || "0"), formData }),
          credentials: "include",
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to generate documents");
        }
        return res.json();
      } catch (err) {
        clearTimeout(timeoutId);
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error("Document generation took too long. Please try again - the AI service may be busy.");
        }
        throw err;
      }
    },
    onSuccess: (data) => {
      setGeneratedDocs(data);
      setIsGenerating(false);
      if (data.partial) {
        toast({ title: "Partial Generation", description: data.message || "Some documents were generated. You can retry the missing ones.", variant: "destructive" });
      } else {
        toast({ title: "Documents Generated", description: "Your Articles of Association and Bylaws have been created" });
      }
      setCurrentStep(4);
    },
    onError: (error: Error) => {
      setIsGenerating(false);
      toast({ title: "Generation Failed", description: error.message || "There was an error generating your documents. Please try again.", variant: "destructive" });
    },
  });

  const saveProgressMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/portal/save-progress", {
        pmaId: parseInt(pmaId || "0"),
        formData,
        currentStep
      }, getPortalHeaders(pmaId || ""));
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/portal", pmaId] });
      queryClient.invalidateQueries({ queryKey: ["/api/portal/clinics"] });
      toast({ title: "Progress Saved", description: formData.customPmaName ? "Your filing progress and PMA name have been saved" : "Your filing progress has been saved" });
    },
  });

  const generateMemberContractMutation = useMutation({
    mutationFn: async () => {
      setIsGeneratingContract(true);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120000);
      try {
        const res = await fetch("/api/portal/generate-member-contract", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            ...getPortalHeaders(pmaId || "")
          },
          body: JSON.stringify({ pmaId: parseInt(pmaId || "0"), customPmaName: formData.customPmaName || undefined }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to generate member contract");
        }
        return res.json();
      } catch (err) {
        clearTimeout(timeoutId);
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error("Generation took too long. Please try again.");
        }
        throw err;
      }
    },
    onSuccess: (data) => {
      setGeneratedDocs(prev => ({ ...prev, memberContract: data.content }));
      setIsGeneratingContract(false);
      toast({ title: "Member Contract Generated", description: "Your member contract is ready" });
    },
    onError: (error: Error) => {
      setIsGeneratingContract(false);
      toast({ title: "Generation Failed", description: error.message || "There was an error generating the member contract. Please try again.", variant: "destructive" });
    },
  });

  const generateNetworkAgreementMutation = useMutation({
    mutationFn: async () => {
      setIsGeneratingNetworkAgreement(true);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120000);
      try {
        const res = await fetch("/api/portal/generate-network-agreement", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            ...getPortalHeaders(pmaId || "")
          },
          body: JSON.stringify({
            pmaId: parseInt(pmaId || "0"),
            officerName: formData.principalOfficerName,
            officerTitle: formData.principalOfficerTitle,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || "Failed to generate network agreement");
        }
        return res.json();
      } catch (err) {
        clearTimeout(timeoutId);
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error("Generation took too long. Please try again.");
        }
        throw err;
      }
    },
    onSuccess: (data) => {
      setGeneratedDocs(prev => ({ ...prev, networkAgreement: data.content }));
      setIsGeneratingNetworkAgreement(false);
      toast({ title: "Network Agreement Generated", description: "Your FFPMA Network Membership Agreement is ready" });
    },
    onError: (error: Error) => {
      setIsGeneratingNetworkAgreement(false);
      toast({ title: "Generation Failed", description: error.message || "There was an error generating the network agreement. Please try again.", variant: "destructive" });
    },
  });

  const clinicNeedsAddendum = ADDENDUM_STATES.includes(formData.clinicState) || ADDENDUM_STATES.includes(pma?.state || "");

  const generateAddendumMutation = useMutation({
    mutationFn: async () => {
      setIsGeneratingAddendum(true);
      const res = await fetch("/api/portal/generate-member-contract-addendum", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          ...getPortalHeaders(pmaId || "")
        },
        body: JSON.stringify({ pmaId: parseInt(pmaId || "0"), clinicState: formData.clinicState }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to generate state addendum");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedDocs(prev => ({ ...prev, stateAddendum: data.content }));
      setIsGeneratingAddendum(false);
      toast({ title: "State Addendum Generated", description: `${data.state} addendum (${data.version}) is ready` });
    },
    onError: (error: Error) => {
      setIsGeneratingAddendum(false);
      toast({ title: "Generation Failed", description: error.message || "There was an error generating the state addendum. Please try again.", variant: "destructive" });
    },
  });

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
    toast({ title: "Copied!", description: `${field} copied to clipboard` });
  };

  const wizardStepNames = ["Clinic Info", "Officer Info", "Governance", "Documents", "EIN Filing"];
  const currentWizardStep = currentStep;
  const totalWizardSteps = wizardStepNames.length;
  const wizardProgressPercentage = totalWizardSteps > 0 ? (currentWizardStep / totalWizardSteps) * 100 : 0;

  return {
    toast,
    currentStep,
    setCurrentStep,
    formData,
    setFormData,
    generatedDocs,
    setGeneratedDocs,
    isGenerating,
    isGeneratingContract,
    isGeneratingNetworkAgreement,
    isGeneratingAddendum,
    einValue,
    setEinValue,
    documentMode,
    setDocumentMode,
    customArticles,
    setCustomArticles,
    customBylaws,
    setCustomBylaws,
    copiedField,
    networkAgreementAccepted,
    setNetworkAgreementAccepted,
    showBoardWarning,
    setShowBoardWarning,
    showEditHelp,
    setShowEditHelp,
    showBankingGuide,
    setShowBankingGuide,
    pma,
    pmaLoading,
    parentPma,
    members,
    filingSteps,
    updateField,
    validateStep1,
    validateStep2,
    saveEinMutation,
    markDocumentsFiledMutation,
    generateDocumentsMutation,
    saveProgressMutation,
    generateMemberContractMutation,
    generateNetworkAgreementMutation,
    generateAddendumMutation,
    clinicNeedsAddendum,
    copyToClipboard,
    wizardStepNames,
    currentWizardStep,
    totalWizardSteps,
    wizardProgressPercentage,
    pmaId,
  };
}

export type PortalState = ReturnType<typeof usePortalState>;
