import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/use-toast";

import ResultsTable from "./ResultsTable";

import { Upload, FileText, Loader2 } from "lucide-react";

interface CalculatorLineResult {
  cpt_code?: string | null;
  calculated_fee?: number | null;
  modifier_applied?: string | null;
  rvu?: number | null;
  conversion_factor?: number | null;
  schedule?: string | null;
  units?: number | null;
  explanation?: string | null;
}

interface KgCalcPayload {
  total_calculated_amount: number;
  region?: string | null;
  provider_type?: string | null;
  designation?: string | null;
  line_results: CalculatorLineResult[];
}

interface CaseExtractPayload {
  service_region_zip: string | null;
  provider_type: string | null;
  designation: string | null;
  lines: Array<{ code: string; units: number; billed_amount?: number | null }>;
}

interface UploadResponsePayload {
  case_extract: CaseExtractPayload;
  kg_calc_base: KgCalcPayload;
  kg_calc_modifiers: KgCalcPayload;
}

interface InstantCaseResponsePayload {
  case_number: string;
  source_pdf: string;
  case_extract?: CaseExtractPayload;
  kg_calc_base?: KgCalcPayload;
  kg_calc_modifiers?: KgCalcPayload;
  kg_calc: KgCalcPayload;
}

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
});

const ComingSoonCard = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [zipOverride, setZipOverride] = useState("");
  const [caseNumber, setCaseNumber] = useState("");

  const [activeTab, setActiveTab] = useState<"base" | "modifiers">("modifiers");
  const [kgCalcBase, setKgCalcBase] = useState<KgCalcPayload | null>(null);
  const [kgCalcModifiers, setKgCalcModifiers] = useState<KgCalcPayload | null>(null);
  const [caseExtract, setCaseExtract] = useState<CaseExtractPayload | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);

  const baseUrl = useMemo(() => {
    const raw = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "");
    return raw || "";
  }, []);

  const uploadMutation = useMutation({
    mutationFn: async (): Promise<UploadResponsePayload> => {
      if (!baseUrl) {
        throw new Error("VITE_API_BASE_URL is not configured yet.");
      }
      if (!selectedFile) {
        throw new Error("Please choose a PDF file first.");
      }

      const formData = new FormData();
      formData.append("file", selectedFile);
      if (zipOverride.trim()) {
        formData.append("service_region_zip", zipOverride.trim());
      }

      const response = await fetch(`${baseUrl}/v1/cases/upload`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.detail || "Unable to extract and calculate from this PDF.");
      }
      return data as UploadResponsePayload;
    },
    onSuccess: (data) => {
      setCaseExtract(data.case_extract);
      setKgCalcBase(data.kg_calc_base);
      setKgCalcModifiers(data.kg_calc_modifiers);
      setActiveTab("modifiers");
      setSourceLabel(selectedFile?.name || "Uploaded PDF");
    },
    onError: (error: Error) => {
      toast({
        title: "Extraction failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const caseNumberMutation = useMutation({
    mutationFn: async (): Promise<InstantCaseResponsePayload> => {
      if (!baseUrl) {
        throw new Error("VITE_API_BASE_URL is not configured yet.");
      }
      const normalized = caseNumber.trim();
      if (!/^\d{8}$/.test(normalized)) {
        throw new Error("Case number must be exactly 8 digits.");
      }

      const response = await fetch(`${baseUrl}/v1/cases/instant-kg-calc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ case_number: normalized }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.detail || "Unable to process this case number.");
      }
      return data as InstantCaseResponsePayload;
    },
    onSuccess: (data) => {
      setCaseExtract(data.case_extract ?? null);
      setKgCalcBase(data.kg_calc_base ?? null);
      setKgCalcModifiers(data.kg_calc_modifiers ?? data.kg_calc);
      setActiveTab(data.kg_calc_modifiers ? "modifiers" : "modifiers");
      setSourceLabel(`${data.case_number} (${data.source_pdf})`);
    },
    onError: (error: Error) => {
      toast({
        title: "Case processing failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const clearResults = () => {
    setCaseExtract(null);
    setKgCalcBase(null);
    setKgCalcModifiers(null);
    setSourceLabel(null);
    setActiveTab("modifiers");
  };

  const current = activeTab === "base" ? kgCalcBase : kgCalcModifiers;
  const isLoading = uploadMutation.isPending || caseNumberMutation.isPending;

  return (
    <Card className="shadow-lg border-border/50 bg-gradient-to-br from-muted/20 to-muted/40">
      <CardHeader>
        <CardTitle className="text-xl">Automated Bill Extraction (LLM)</CardTitle>
        <CardDescription>
          Upload NF-3 / CMS-1500 PDFs or process a case number to automatically extract and calculate CPT fees.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-5">
            <div className="space-y-2">
              <Label className="text-sm font-medium">Upload NF-3 / CMS-1500 (PDF)</Label>
              <div className="flex flex-col gap-2">
                <Input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="zip-override" className="text-xs text-muted-foreground">
                      ZIP override (optional)
                    </Label>
                    <Input
                      id="zip-override"
                      placeholder="11795"
                      value={zipOverride}
                      onChange={(e) => setZipOverride(e.target.value)}
                      maxLength={10}
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      className="w-full"
                      disabled={isLoading || !selectedFile}
                      onClick={() => uploadMutation.mutate()}
                    >
                      {uploadMutation.isPending ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Extracting…
                        </>
                      ) : (
                        <>
                          <Upload className="mr-2 h-4 w-4" />
                          Extract & Calculate
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Uses an LLM to extract ZIP, designation, and CPT lines from the PDF, then prices them using the fee engine.
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium">Process Case Number</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder="8-digit case number"
                  value={caseNumber}
                  onChange={(e) => setCaseNumber(e.target.value)}
                  maxLength={8}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={isLoading}
                  onClick={() => caseNumberMutation.mutate()}
                >
                  {caseNumberMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Processing…
                    </>
                  ) : (
                    <>
                      <FileText className="mr-2 h-4 w-4" />
                      Process
                    </>
                  )}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Looks up the matching PDF on the server, runs LLM extraction, then calculates fees.
              </p>
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="ghost" className="px-3" onClick={clearResults} disabled={isLoading}>
                Clear results
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            {current ? (
              <Card className="bg-white/80 border-white/60 shadow-xl ring-1 ring-teal-100/60 backdrop-blur">
                <CardContent className="pt-6 pb-6 space-y-4">
                  <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "base" | "modifiers")} className="w-full">
                    <div className="flex justify-center">
                      <TabsList className="grid grid-cols-2 bg-slate-100 h-9 w-auto">
                        <TabsTrigger value="base" className="text-xs px-4">
                          Base Fee
                        </TabsTrigger>
                        <TabsTrigger value="modifiers" className="text-xs px-4">
                          With Modifiers
                        </TabsTrigger>
                      </TabsList>
                    </div>

                    <TabsContent value="base" className="mt-4">
                      <div className="text-center">
                        <p className="text-4xl font-bold text-slate-800">
                          {currencyFormatter.format(kgCalcBase?.total_calculated_amount || 0)}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">Allowed Fee</p>
                      </div>
                    </TabsContent>

                    <TabsContent value="modifiers" className="mt-4">
                      <div className="text-center">
                        <p className="text-4xl font-bold text-slate-800">
                          {currencyFormatter.format(kgCalcModifiers?.total_calculated_amount || 0)}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">Allowed Fee</p>
                      </div>
                    </TabsContent>
                  </Tabs>

                  <div className="grid grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-200/60">
                    <div>
                      <p className="text-xs text-slate-500">Source</p>
                      <p className="font-medium text-slate-800 truncate" title={sourceLabel || undefined}>
                        {sourceLabel || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Region</p>
                      <p className="font-medium text-slate-800">{current.region || "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Provider Type</p>
                      <p className="font-medium text-slate-800">{current.provider_type || "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Designation</p>
                      <p className="font-medium text-slate-800">{current.designation || "—"}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card className="bg-white/60 border-white/60 shadow">
                <CardContent className="pt-6 pb-6">
                  <p className="text-sm text-slate-600">
                    Upload a PDF or process a case number to see extracted line items and the fee table here.
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        {current?.line_results?.length ? (
          <ResultsTable results={current.line_results} />
        ) : null}

        {caseExtract ? (
          <div className="rounded-md border border-border/60 bg-white/60 p-3">
            <p className="text-xs text-muted-foreground mb-2">Extracted (normalized) `case_extract`</p>
            <pre className="text-xs overflow-x-auto whitespace-pre-wrap">
              {JSON.stringify(caseExtract, null, 2)}
            </pre>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};

export default ComingSoonCard;
