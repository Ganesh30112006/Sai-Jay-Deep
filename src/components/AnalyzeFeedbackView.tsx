import React, { useState, useRef } from "react";
import { FeedbackItem, AnalysisResponse, EngineStatus } from "../types";
import { analyzeSingleFeedback, analyzeBatchFeedbacks, parseFeedbackCSV } from "../services/api";
import type { ParsedFeedbackRow } from "../lib/csv";
import { todayISO, SOURCE_LABEL, llmLabel } from "../lib/stats";
import {
  Zap,
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Tag,
  ArrowRight,
  Database,
  RefreshCw,
  Clock,
  Download,
  Check,
  AlertTriangle,
  Info,
} from "lucide-react";

interface Props {
  engineStatus: EngineStatus | null;
  onSaveFeedbacks: (feedbacks: FeedbackItem[]) => Promise<FeedbackItem[]>;
  onNavigateToFeedbackTable: () => void;
}

const MAX_ROWS = 500;

export const AnalyzeFeedbackView: React.FC<Props> = ({ engineStatus, onSaveFeedbacks, onNavigateToFeedbackTable }) => {
  const engineName = (engineStatus?.llm.available && llmLabel(engineStatus.llm)) || "the local AI model";
  const [activeTab, setActiveTab] = useState<"single" | "bulk">("single");

  // Single feedback state
  const [feedbackText, setFeedbackText] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [isAnalyzingSingle, setIsAnalyzingSingle] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [singleResult, setSingleResult] = useState<AnalysisResponse | null>(null);
  const [singleSaved, setSingleSaved] = useState(false);
  const [singleError, setSingleError] = useState<string | null>(null);

  // Bulk feedback state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvRows, setCsvRows] = useState<ParsedFeedbackRow[]>([]);
  const csvParsedCount = csvRows.length;
  const [bulkProcessingStep, setBulkProcessingStep] = useState<"idle" | "analyzing" | "complete">("idle");
  const [bulkResults, setBulkResults] = useState<FeedbackItem[]>([]);
  const [bulkSources, setBulkSources] = useState<Record<string, number>>({});
  const [bulkImported, setBulkImported] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pre-configured sample feedback prompts
  const sampleFeedbacks = [
    {
      name: "Rahul",
      text: "Amazing product quality and very fast delivery! The packaging was sturdy and arrived in pristine condition.",
    },
    {
      name: "Priya",
      text: "Customer support took too long to respond. I had to wait over 48 hours just to get a basic update on my return request.",
    },
    {
      name: "David",
      text: "The product is good but the price is slightly high compared to other alternatives in the market.",
    },
    {
      name: "Sarah",
      text: "Very happy with the packaging and overall experience. Unboxing was delightful and setup took less than 5 minutes.",
    },
    {
      name: "Marcus",
      text: "I received the product two days late. The tracking link was never updated after leaving the hub.",
    },
  ];

  const handleAnalyzeSingle = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!feedbackText.trim()) {
      setSingleError("Please enter customer feedback text before analyzing.");
      return;
    }

    setSingleError(null);
    setIsAnalyzingSingle(true);
    setSingleResult(null);
    setSingleSaved(false);

    try {
      setSingleResult(await analyzeSingleFeedback(feedbackText.trim()));
    } catch (err: any) {
      setSingleError(err?.message || "We couldn't analyse this feedback. Please try again.");
    } finally {
      setIsAnalyzingSingle(false);
    }
  };

  const handleSaveToDatabase = async () => {
    if (!singleResult) return;
    const newItem: FeedbackItem = {
      id: "new",
      customerName: customerName.trim() || "Anonymous Customer",
      feedbackText: feedbackText.trim(),
      sentiment: singleResult.sentiment,
      confidence: singleResult.confidence,
      topics: singleResult.topics,
      keywords: singleResult.keywords,
      summary: singleResult.summary,
      complaintDetected: singleResult.complaintDetected,
      complaintCategory: singleResult.complaintCategory,
      actionRecommendation: singleResult.actionRecommendation,
      createdAt: todayISO(),
      status: singleResult.complaintDetected ? "Flagged" : "Analyzed",
      source: singleResult.source,
      modelName: singleResult.modelName,
    };
    setIsSaving(true);
    try {
      await onSaveFeedbacks([newItem]);
      setSingleSaved(true);
    } catch (err: any) {
      setSingleError(err?.message || "Could not save. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  // Bulk CSV handling
  const handleFileChange = (file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv") && file.type !== "text/csv") {
      setBulkError("Please upload a CSV file (.csv).");
      return;
    }
    setBulkError(null);
    setCsvFile(file);
    setCsvRows([]);
    setBulkResults([]);
    setBulkImported(false);
    setBulkProcessingStep("idle");

    const reader = new FileReader();
    reader.onload = (e) => {
      const parsed = parseFeedbackCSV(e.target?.result as string);
      if (parsed.length === 0) {
        setBulkError("No feedback rows were found. The file needs a column of feedback text (for example a \"Feedback\" or \"Review\" column).");
      } else if (parsed.length > MAX_ROWS) {
        setBulkError(`This file has ${parsed.length} rows. Please upload at most ${MAX_ROWS} rows at a time.`);
      } else {
        setCsvRows(parsed);
      }
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleStartBulkAnalysis = async () => {
    if (csvRows.length === 0) return;
    setBulkError(null);
    setBulkProcessingStep("analyzing");
    try {
      const r = await analyzeBatchFeedbacks(csvRows);
      setBulkResults(r.results);
      setBulkSources(r.sources || {});
      setBulkProcessingStep("complete");
    } catch (err: any) {
      setBulkError(err?.message || "The batch could not be analysed. Please try again.");
      setBulkProcessingStep("idle");
    }
  };

  const handleLoadDemoCSV = () => {
    const demoCsv = `Customer,Feedback
Rahul Sharma,"Amazing product quality and very fast delivery! Packaging was supreme."
Priya Patel,"Customer support took too long to respond. Waited over 48 hours for an exchange."
David Miller,"The product is good but the price is slightly high compared to other brands."
Sarah Jenkins,"Very happy with the packaging and overall experience. Super clean interface."
Marcus Vance,"I received the product two days late. Tracking updates were completely absent."`;

    const blob = new Blob([demoCsv], { type: "text/csv" });
    const file = new File([blob], "demo_customer_feedback.csv", { type: "text/csv" });
    handleFileChange(file);
  };

  const handleCommitBulkToDashboard = async () => {
    if (bulkResults.length === 0 || bulkImported) return;
    try {
      await onSaveFeedbacks(bulkResults);
      setBulkImported(true);
      onNavigateToFeedbackTable();
    } catch (err: any) {
      setBulkError(err?.message || "Could not save the results. Please try again.");
    }
  };

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
          Analyze Feedback
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          Analyse one review or a CSV file. Reviews are currently analysed by {engineName}.
        </p>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center gap-2 p-1.5 bg-slate-100 rounded-2xl w-fit">
        <button
          id="tab-analyze-single"
          onClick={() => setActiveTab("single")}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2 ${
            activeTab === "single"
              ? "bg-white text-indigo-700 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Zap className="w-4 h-4 text-indigo-600" />
          Option 1: Individual Feedback
        </button>
        <button
          id="tab-analyze-bulk"
          onClick={() => setActiveTab("bulk")}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2 ${
            activeTab === "bulk"
              ? "bg-white text-indigo-700 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Upload className="w-4 h-4 text-indigo-600" />
          Option 2: Bulk CSV Analysis
        </button>
      </div>

      {/* OPTION 1: INDIVIDUAL FEEDBACK */}
      {activeTab === "single" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Form */}
          <div className="lg:col-span-7 p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Single Review Ingestion
              </span>
              <h2 className="text-base font-bold text-slate-900 mt-1">
                Analyze Individual Customer Feedback
              </h2>
            </div>

            {/* Quick Sample Presets */}
            <div>
              <span className="text-[11px] font-semibold text-slate-500">Quick Test Samples:</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sampleFeedbacks.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setFeedbackText(sample.text);
                      setCustomerName(sample.name);
                      setSingleResult(null);
                      setSingleSaved(false);
                      setSingleError(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 text-[11px] font-medium text-slate-700 transition-colors truncate max-w-[200px]"
                    title={sample.text}
                  >
                    "{sample.text.slice(0, 26)}..."
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleAnalyzeSingle} className="space-y-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Name (Optional)
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer Feedback Text <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="feedback-input-textarea"
                  rows={4}
                  required
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Paste customer feedback here..."
                  className="w-full p-3.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-900 leading-relaxed"
                />
              </div>

              {singleError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {singleError}
                </div>
              )}

              <button
                id="analyze-with-ai-btn"
                type="submit"
                disabled={isAnalyzingSingle || !feedbackText.trim()}
                className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-200 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isAnalyzingSingle ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Analysing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Analyze with AI</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Result Card */}
          <div className="lg:col-span-5 p-5 sm:p-6 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
            {isAnalyzingSingle ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center animate-pulse">
                  <Sparkles className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Analysing with {engineName}...</h3>
                  <p className="text-xs text-slate-400 mt-1">The first analysis after starting the server can take longer while the model loads.</p>
                </div>
              </div>
            ) : singleResult ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    AI Analysis Result
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {SOURCE_LABEL[singleResult.source] || singleResult.source}
                  </span>
                </div>

                {/* Sentiment & Confidence */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400">Sentiment</span>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`text-sm font-black px-2.5 py-0.5 rounded-md ${
                          singleResult.sentiment === "Positive"
                            ? "bg-emerald-100 text-emerald-800"
                            : singleResult.sentiment === "Negative"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {singleResult.sentiment}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase text-slate-400">Confidence</span>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {singleResult.confidence}%
                    </div>
                  </div>
                </div>

                {/* Detected Topics */}
                <div>
                  <span className="text-xs font-bold text-slate-600 block mb-1.5">
                    Detected Topics
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {singleResult.topics.map((t, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100 flex items-center gap-1"
                      >
                        <Tag className="w-3 h-3 text-indigo-500" />
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Keywords */}
                <div>
                  <span className="text-xs font-bold text-slate-600 block mb-1.5">
                    Important Keywords
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {singleResult.keywords.map((kw, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200"
                      >
                        #{kw}
                      </span>
                    ))}
                  </div>
                </div>

                {/* AI Summary */}
                <div className="p-3.5 bg-gradient-to-br from-indigo-50/70 to-purple-50/40 rounded-xl border border-indigo-100">
                  <div className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    {singleResult.source === "local-model" ? "Key sentence (extracted from the review)" : "Summary"}
                  </div>
                  <p className="text-xs text-slate-700 mt-1.5 leading-relaxed italic">
                    "{singleResult.summary}"
                  </p>

                  {singleResult.actionRecommendation && (
                    <div className="mt-2.5 pt-2 border-t border-indigo-100/70 text-xs">
                      <span className="font-bold text-indigo-950">{singleResult.source === "local-model" ? "Suggested action (rule-based): " : "Suggested action: "}</span>
                      <span className="text-slate-600">{singleResult.actionRecommendation}</span>
                    </div>
                  )}
                </div>

                {/* Commit Button */}
                <div className="pt-2">
                  <button
                    id="save-to-database-btn"
                    onClick={handleSaveToDatabase}
                    disabled={singleSaved || isSaving}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                      singleSaved
                        ? "bg-emerald-600 text-white cursor-default"
                        : "bg-slate-900 hover:bg-slate-800 text-white shadow-xs"
                    }`}
                  >
                    {singleSaved ? (
                      <>
                        <Check className="w-4 h-4" />
                        Added to Feedback Database
                      </>
                    ) : (
                      <>
                        <Database className="w-4 h-4" />
                        {isSaving ? "Saving..." : "Save to Feedback Database"}
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-700">Awaiting Feedback Input</h3>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                    Type or paste a review on the left and click "Analyze with AI".
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* OPTION 2: BULK CSV ANALYSIS */}
      {activeTab === "bulk" && (
        <div className="space-y-6">
          {/* Visual Pipeline Bar */}
          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-3">
              Batch Pipeline Flow
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              {[
                { label: "Upload CSV", status: csvParsedCount > 0 ? "done" : "current", icon: Upload },
                { label: "Read rows", status: csvParsedCount > 0 ? "done" : "pending", icon: FileText },
                { label: "AI Analysis", status: bulkProcessingStep === "complete" ? "done" : bulkProcessingStep === "analyzing" ? "current" : "pending", icon: Sparkles },
                { label: "Saved to Dashboard", status: bulkImported ? "done" : "pending", icon: Database },
              ].map((step, idx) => {
                const Icon = step.icon;
                const isDone = step.status === "done";
                const isCurrent = step.status === "current";
                return (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 ${
                      isDone
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : isCurrent
                        ? "bg-indigo-50 text-indigo-700 border-indigo-200 ring-2 ring-indigo-500/20"
                        : "bg-slate-50 text-slate-400 border-slate-200"
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isCurrent && step.label === "AI Analysis" ? "animate-pulse" : ""}`} />
                    <span>{step.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Drag and Drop Box */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="p-8 sm:p-12 bg-white rounded-2xl border-2 border-dashed border-slate-300 hover:border-indigo-400 transition-colors text-center space-y-4 cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileChange(e.target.files[0]);
                }
              }}
            />

            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto flex items-center justify-center">
              <Upload className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-bold text-slate-900">
                {csvFile ? csvFile.name : "Drag and drop your CSV file here, or browse"}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Needs a feedback column (e.g. "Feedback", "Review" or "Comment"). Optional columns: Customer/Name, Date, Rating. Up to {MAX_ROWS} rows.
              </p>
            </div>

            {csvFile && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>{csvParsedCount} reviews ready for bulk AI analysis</span>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleLoadDemoCSV();
                }}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold border border-slate-200 transition-colors"
              >
                Load Pre-Configured Demo CSV (5 Reviews)
              </button>
            </div>
          </div>

          {bulkError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {bulkError}
            </div>
          )}

          {/* Action and Progress */}
          {csvParsedCount > 0 && bulkProcessingStep !== "complete" && (
            <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
              {bulkProcessingStep === "analyzing" && (
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
                  Analysing {csvParsedCount} reviews with {engineName}. This can take a minute for large files.
                </div>
              )}
              <button
                id="start-bulk-analysis-btn"
                onClick={handleStartBulkAnalysis}
                disabled={bulkProcessingStep === "analyzing"}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-200 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                Start Analysis ({csvParsedCount} reviews)
              </button>
            </div>
          )}

          {/* Results Table */}
          {bulkResults.length > 0 && (
            <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Bulk Processing Complete ({bulkResults.length} Analyzed)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Analysed by:{" "}
                    {Object.entries(bulkSources)
                      .map(([k, n]) => `${SOURCE_LABEL[k] || k} (${n})`)
                      .join(", ")}
                    . Results are not saved until you import them.
                  </p>
                </div>
                <button
                  id="import-bulk-to-dashboard-btn"
                  onClick={handleCommitBulkToDashboard}
                  disabled={bulkImported}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-all flex items-center gap-2 self-start sm:self-auto disabled:opacity-60"
                >
                  <Database className="w-4 h-4" />
                  {bulkImported ? "Imported" : "Import All to Main Dashboard"}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Feedback</th>
                      <th className="p-3">Sentiment</th>
                      <th className="p-3">Confidence</th>
                      <th className="p-3">Detected Topics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {bulkResults.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70">
                        <td className="p-3 font-semibold text-slate-900">{item.customerName}</td>
                        <td className="p-3 max-w-xs truncate">"{item.feedbackText}"</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              item.sentiment === "Positive"
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : item.sentiment === "Negative"
                                ? "bg-rose-50 text-rose-700 border border-rose-200"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                            }`}
                          >
                            {item.sentiment}
                          </span>
                        </td>
                        <td className="p-3 font-bold">{item.confidence}%</td>
                        <td className="p-3">
                          <div className="flex gap-1 flex-wrap">
                            {item.topics.map((t, i) => (
                              <span key={i} className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded">
                                {t}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
