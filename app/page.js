"use client";

import React, { useState, useEffect } from "react";
import {
  Upload,
  Download,
  History,
  Trash2,
  Brain,
  CheckCircle,
} from "lucide-react";

export default function MeetingMinutesGenerator() {
  const [file, setFile] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [meetingMinutes, setMeetingMinutes] = useState(null);
  const [error, setError] = useState(null);
  const [mcpAnalysis, setMcpAnalysis] = useState(null);
  const [savedMinutes, setSavedMinutes] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [exportFormat, setExportFormat] = useState("txt");

  useEffect(() => {
    const saved = localStorage.getItem("meeting-minutes-history");
    if (saved) {
      try {
        setSavedMinutes(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load history");
      }
    }
  }, []);

  const mcpDecisionEngine = (text) => {
    const wordCount = text.split(/\s+/).length;
    const actionCount =
      text.match(
        /\b(will|should|must|action|task|assigned|responsible|need to)\b/gi
      )?.length || 0;
    const decisionCount =
      text.match(/\b(decided|agreed|approved|confirmed|resolved)\b/gi)
        ?.length || 0;
    const hasDialogue = /^[A-Z][a-z]+\s*:/m.test(text);
    const hasAttendeeList = /\b(present|attendees|participants):/i.test(text);

    const decisions = {
      shouldSummarize: wordCount > 100,
      shouldExtractParticipants: hasDialogue || hasAttendeeList,
      shouldExtractActionItems: actionCount >= 2,
      shouldExtractDecisions: decisionCount >= 1,
      shouldExtractKeyPoints: wordCount > 50,
      confidenceScore: 0,
    };

    let confidence = 0;
    if (decisions.shouldSummarize) confidence += 20;
    if (decisions.shouldExtractParticipants) confidence += 20;
    if (decisions.shouldExtractActionItems) confidence += 25;
    if (decisions.shouldExtractDecisions) confidence += 20;
    if (decisions.shouldExtractKeyPoints) confidence += 15;
    decisions.confidenceScore = confidence;

    const reasoning = [];
    if (wordCount > 100) reasoning.push(`${wordCount} words - summary recommended`);
    if (hasDialogue) reasoning.push("Dialogue format detected");
    if (actionCount >= 2) reasoning.push(`${actionCount} action keywords found`);
    if (decisionCount >= 1) reasoning.push(`${decisionCount} decision keywords found`);

    return { decisions, reasoning };
  };

  const handleFileUpload = async (event) => {
    const uploadedFile = event.target.files[0];
    if (!uploadedFile) return;

    setFile(uploadedFile);
    setError(null);
    setIsProcessing(true);
    setMcpAnalysis(null);

    try {
      let text = "";

      if (uploadedFile.type === "text/plain") {
        text = await uploadedFile.text();
      } else if (
        uploadedFile.type === "application/pdf" ||
        uploadedFile.name.endsWith(".pdf")
      ) {
        const arrayBuffer = await uploadedFile.arrayBuffer();

        if (!window.pdfjsLib) {
          const script = document.createElement("script");
          script.src =
            "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
          document.head.appendChild(script);

          await new Promise((resolve, reject) => {
            script.onload = resolve;
            script.onerror = reject;
          });

          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        }

        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let fullText = "";

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item) => item.str).join(" ");
          fullText += pageText + "\n";
        }

        text = fullText;

        if (!text.trim()) {
          throw new Error("PDF appears to be empty");
        }
      } else {
        throw new Error("Please upload TXT or PDF files only");
      }

      setTimeout(() => {
        const mcpResult = mcpDecisionEngine(text);
        setMcpAnalysis(mcpResult);

        setTimeout(() => {
          const lines = text.split("\n").filter((line) => line.trim());
          const minutes = {
            id: Date.now(),
            title: uploadedFile.name.replace(/\.[^/.]+$/, ""),
            date: new Date().toLocaleDateString("en-US", {
              year: "numeric",
              month: "long",
              day: "numeric",
            }),
            time: new Date().toLocaleTimeString("en-US", {
              hour: "2-digit",
              minute: "2-digit",
            }),
            attendees: mcpResult.decisions.shouldExtractParticipants
              ? extractAttendees(text)
              : null,
            summary: mcpResult.decisions.shouldSummarize
              ? extractSummary(lines)
              : null,
            keyPoints: mcpResult.decisions.shouldExtractKeyPoints
              ? extractKeyPoints(lines)
              : null,
            actionItems: mcpResult.decisions.shouldExtractActionItems
              ? extractActions(lines)
              : null,
            decisions: mcpResult.decisions.shouldExtractDecisions
              ? extractDecisions(lines)
              : null,
            transcript: text,
            mcpConfidence: mcpResult.decisions.confidenceScore,
          };
          setMeetingMinutes(minutes);
          setIsProcessing(false);
          saveToHistory(minutes);
        }, 1000);
      }, 1500);
    } catch (err) {
      setError(err.message);
      setIsProcessing(false);
      setFile(null);
    }
  };

  const saveToHistory = (minutes) => {
    const updated = [minutes, ...savedMinutes].slice(0, 10);
    setSavedMinutes(updated);
    localStorage.setItem("meeting-minutes-history", JSON.stringify(updated));
  };

  const loadFromHistory = (item) => {
    setMeetingMinutes(item);
    setMcpAnalysis({
      decisions: {
        shouldSummarize: !!item.summary,
        shouldExtractParticipants: !!item.attendees,
        shouldExtractActionItems: !!item.actionItems,
        shouldExtractDecisions: !!item.decisions,
        shouldExtractKeyPoints: !!item.keyPoints,
        confidenceScore: item.mcpConfidence,
      },
      reasoning: [`Loaded from history - ${item.date}`],
    });
    setShowHistory(false);
  };

  const deleteFromHistory = (id) => {
    const updated = savedMinutes.filter((item) => item.id !== id);
    setSavedMinutes(updated);
    localStorage.setItem("meeting-minutes-history", JSON.stringify(updated));
  };

  const clearHistory = () => {
    if (confirm("Clear all history?")) {
      setSavedMinutes([]);
      localStorage.removeItem("meeting-minutes-history");
    }
  };

  const extractAttendees = (text) => {
    const attendees = new Set();
    const lines = text.split("\n");

    lines.forEach((line) => {
      if (/\b(present|attendees|participants):/i.test(line)) {
        const names = line.split(":")[1]?.split(/[,;&]/) || [];
        names.forEach((name) => {
          const trimmed = name.trim();
          if (trimmed.length > 2 && /^[A-Z]/.test(trimmed)) {
            attendees.add(trimmed);
          }
        });
      }
    });

    const matches = text.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*:/gm
    ) || [];
    matches.forEach((match) => {
      const name = match.replace(":", "").trim();
      if (name.length > 2) attendees.add(name);
    });

    return attendees.size > 0
      ? Array.from(attendees).slice(0, 10)
      : ["Participants detected"];
  };

  const extractSummary = (lines) => {
    const text = lines.join(" ");
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
    return sentences.slice(0, 3).join(" ") || "Meeting summary";
  };

  const extractKeyPoints = (lines) => {
    const text = lines.join(" ");
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
    return sentences
      .filter((s) => s.length > 30 && s.length < 150)
      .slice(0, 6);
  };

  const extractActions = (lines) => {
    const actions = [];
    const text = lines.join(" ");
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];

    sentences.forEach((sentence) => {
      if (/\b(will|should|must|action|task)\b/i.test(sentence)) {
        let task = sentence.trim().substring(0, 120);

        let assignee = "To be assigned";
        const assigneeMatch = sentence.match(
          /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:will|should|must)/i
        );
        if (assigneeMatch) assignee = assigneeMatch[1];

        let deadline = "TBD";
        const deadlineMatch = sentence.match(
          /(?:by|due)\s+((?:next|this)\s+\w+|\w+\s+\d{1,2})/i
        );
        if (deadlineMatch) deadline = deadlineMatch[1];

        actions.push({ task, assignee, deadline });
      }
    });

    return actions.slice(0, 8);
  };

  const extractDecisions = (lines) => {
    const decisions = [];
    const text = lines.join(" ");
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];

    sentences.forEach((sentence) => {
      if (/\b(decided|agreed|approved)\b/i.test(sentence)) {
        decisions.push(sentence.trim().substring(0, 150));
      }
    });

    return decisions.slice(0, 6);
  };

  const handleDownload = () => {
    let content = "";
    let filename = `minutes-${Date.now()}`;

    if (exportFormat === "txt") {
      content = `
MEETING MINUTES
${meetingMinutes.title}
Date: ${meetingMinutes.date}
MCP Confidence: ${meetingMinutes.mcpConfidence}%

${meetingMinutes.summary ? `SUMMARY:\n${meetingMinutes.summary}\n\n` : ""}
${meetingMinutes.attendees ? `ATTENDEES:\n${meetingMinutes.attendees
        .map((a) => `- ${a}`)
        .join("\n")}\n\n` : ""}
${meetingMinutes.keyPoints?.length ? `KEY POINTS:\n${meetingMinutes.keyPoints
        .map((p, i) => `${i + 1}. ${p}`)
        .join("\n")}\n\n` : ""}
${meetingMinutes.decisions?.length ? `DECISIONS:\n${meetingMinutes.decisions
        .map((d, i) => `${i + 1}. ${d}`)
        .join("\n")}\n\n` : ""}
${meetingMinutes.actionItems?.length ? `ACTION ITEMS:\n${meetingMinutes.actionItems
        .map(
          (a, i) =>
            `${i + 1}. ${a.task} (${a.assignee} - ${a.deadline})`
        )
        .join("\n")}\n\n` : ""}
      `.trim();
      filename += ".txt";
    } else if (exportFormat === "json") {
      content = JSON.stringify(meetingMinutes, null, 2);
      filename += ".json";
    }

    const blob = new Blob([content], {
      type: exportFormat === "json" ? "application/json" : "text/plain",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 text-slate-900">
      {/* HEADER */}
      <header className="bg-white shadow-sm border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="bg-gradient-to-r from-indigo-600 to-purple-600 p-3 rounded-xl">
                <Brain className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900">
                  MCP Meeting Minutes
                </h1>
                <p className="text-xs text-slate-600">Enhanced Edition</p>
              </div>
            </div>

            {savedMinutes.length > 0 && (
              <button
                onClick={() => setShowHistory(!showHistory)}
                className="flex items-center space-x-2 bg-indigo-50 text-indigo-700 px-4 py-2 rounded-lg hover:bg-indigo-100 text-sm font-medium"
              >
                <History className="w-4 h-4" />
                <span>History ({savedMinutes.length})</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* MAIN */}
      <main className="max-w-7xl mx-auto px-4 py-8">
        {showHistory && (
          <div className="mb-8 bg-white rounded-2xl p-6 shadow-md border border-slate-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-slate-900">
                Recent Minutes
              </h3>
              <button
                onClick={clearHistory}
                className="text-red-600 text-sm flex items-center space-x-1 hover:text-red-700"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear All</span>
              </button>
            </div>
            <div className="space-y-3">
              {savedMinutes.map((item) => (
                <div
                  key={item.id}
                  className="flex justify-between items-center p-4 bg-slate-50 rounded-lg"
                >
                  <div className="flex-1">
                    <p className="font-semibold text-slate-900">
                      {item.title}
                    </p>
                    <p className="text-sm text-slate-600">
                      {item.date} • {item.mcpConfidence}%
                    </p>
                  </div>
                  <div className="flex space-x-2">
                    <button
                      onClick={() => loadFromHistory(item)}
                      className="text-indigo-700 text-sm font-medium px-3 py-1 bg-indigo-50 rounded hover:bg-indigo-100"
                    >
                      Load
                    </button>
                    <button
                      onClick={() => deleteFromHistory(item.id)}
                      className="text-red-600 p-1 hover:text-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LANDING / UPLOAD STATE */}
        {!meetingMinutes && !mcpAnalysis && (
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-4xl md:text-5xl font-bold text-slate-900 mb-4">
                Intelligent Transcript Analysis
              </h2>
              <p className="text-lg md:text-xl text-slate-600">
                MCP decides what to extract • Privacy-first • Zero cost
              </p>
            </div>

            <div className="bg-white rounded-3xl shadow-xl p-10 border border-slate-200">
              {error && (
                <div className="mb-6 bg-yellow-50 border-l-4 border-yellow-400 rounded-lg p-5">
                  <p className="text-yellow-800">{error}</p>
                </div>
              )}

              <label htmlFor="file-upload" className="cursor-pointer block">
                <div className="text-center">
                  <div className="bg-gradient-to-br from-indigo-500 to-purple-600 p-6 rounded-full inline-block mb-6">
                    <Upload className="w-16 h-16 text-white" />
                  </div>

                  <p className="text-2xl font-bold text-slate-900 mb-2">
                    {file ? file.name : "Upload Transcript"}
                  </p>
                  <p className="text-slate-500 mb-8">PDF or TXT files</p>

                  <input
                    id="file-upload"
                    type="file"
                    className="hidden"
                    accept=".pdf,.txt"
                    onChange={handleFileUpload}
                  />

                  <button className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-10 py-4 rounded-xl font-bold text-lg hover:scale-105 transition-all">
                    Choose File
                  </button>
                </div>
              </label>

              {isProcessing && !mcpAnalysis && (
                <div className="mt-10 text-center">
                  <div className="w-16 h-16 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mx-auto mb-4"></div>
                  <p className="text-slate-700 font-semibold">
                    Reading transcript...
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MCP ANALYSIS STATE */}
        {mcpAnalysis && isProcessing && (
          <div className="max-w-4xl mx-auto">
            <div className="bg-white rounded-2xl p-8 shadow-xl border border-slate-200">
              <h3 className="text-2xl font-bold mb-6 flex items-center text-slate-900">
                <Brain className="w-6 h-6 mr-2 text-indigo-600" />
                MCP Analysis
              </h3>

              <div className="bg-indigo-50 rounded-xl p-5 mb-6">
                <div className="flex justify-between mb-3">
                  <span className="font-semibold text-slate-900">
                    Confidence
                  </span>
                  <span className="text-2xl font-bold text-indigo-600">
                    {mcpAnalysis.decisions.confidenceScore}%
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-3">
                  <div
                    className="bg-indigo-600 h-3 rounded-full transition-all duration-1000"
                    style={{
                      width: `${mcpAnalysis.decisions.confidenceScore}%`,
                    }}
                  ></div>
                </div>
              </div>

              <div className="space-y-2 mb-6">
                <div className="flex justify-between p-3 bg-slate-50 rounded">
                  <span className="text-slate-800">Summarize</span>
                  <span
                    className={
                      mcpAnalysis.decisions.shouldSummarize
                        ? "text-green-600 font-bold"
                        : "text-slate-400"
                    }
                  >
                    {mcpAnalysis.decisions.shouldSummarize ? "✓ Yes" : "✗ No"}
                  </span>
                </div>
                <div className="flex justify-between p-3 bg-slate-50 rounded">
                  <span className="text-slate-800">Extract Participants</span>
                  <span
                    className={
                      mcpAnalysis.decisions.shouldExtractParticipants
                        ? "text-green-600 font-bold"
                        : "text-slate-400"
                    }
                  >
                    {mcpAnalysis.decisions.shouldExtractParticipants
                      ? "✓ Yes"
                      : "✗ No"}
                  </span>
                </div>
                <div className="flex justify-between p-3 bg-slate-50 rounded">
                  <span className="text-slate-800">Extract Actions</span>
                  <span
                    className={
                      mcpAnalysis.decisions.shouldExtractActionItems
                        ? "text-green-600 font-bold"
                        : "text-slate-400"
                    }
                  >
                    {mcpAnalysis.decisions.shouldExtractActionItems
                      ? "✓ Yes"
                      : "✗ No"}
                  </span>
                </div>
                <div className="flex justify-between p-3 bg-slate-50 rounded">
                  <span className="text-slate-800">Extract Decisions</span>
                  <span
                    className={
                      mcpAnalysis.decisions.shouldExtractDecisions
                        ? "text-green-600 font-bold"
                        : "text-slate-400"
                    }
                  >
                    {mcpAnalysis.decisions.shouldExtractDecisions
                      ? "✓ Yes"
                      : "✗ No"}
                  </span>
                </div>
              </div>

              <div className="bg-blue-50 rounded-xl p-5">
                <h4 className="font-semibold mb-3 text-slate-900">
                  Reasoning:
                </h4>
                {mcpAnalysis.reasoning.map((reason, idx) => (
                  <div
                    key={idx}
                    className="flex items-start space-x-2 mb-2 text-slate-800"
                  >
                    <CheckCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* RESULT STATE */}
        {meetingMinutes && !isProcessing && (
          <div className="max-w-5xl mx-auto space-y-6">
            {/* HEADER CARD */}
            <div className="bg-white rounded-2xl p-6 shadow-md border border-slate-200">
              <div className="flex justify-between items-center mb-4">
                <div>
                  <h2 className="text-3xl font-bold text-slate-900">
                    {meetingMinutes.title}
                  </h2>
                  <p className="text-slate-600">
                    {meetingMinutes.date} • {meetingMinutes.mcpConfidence}%
                    {" confidence"}
                  </p>
                </div>
                <div className="flex items-center space-x-3">
                  <select
                    value={exportFormat}
                    onChange={(e) => setExportFormat(e.target.value)}
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800 bg-white"
                  >
                    <option value="txt">TXT</option>
                    <option value="json">JSON</option>
                  </select>
                  <button
                    onClick={handleDownload}
                    className="bg-indigo-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-700 flex items-center space-x-2 text-sm"
                  >
                    <Download className="w-5 h-5" />
                    <span>Download</span>
                  </button>
                  <button
                    onClick={() => {
                      setMeetingMinutes(null);
                      setMcpAnalysis(null);
                      setFile(null);
                    }}
                    className="bg-slate-200 px-6 py-3 rounded-xl font-semibold hover:bg-slate-300 text-sm text-slate-800"
                  >
                    New
                  </button>
                </div>
              </div>
            </div>

            {/* SUMMARY */}
            {meetingMinutes.summary && (
              <div className="bg-white rounded-2xl p-8 shadow-md border border-slate-200">
                <h4 className="text-2xl font-bold mb-4 text-slate-900">
                  Summary
                </h4>
                <p className="text-slate-800 bg-blue-50 p-5 rounded-xl">
                  {meetingMinutes.summary}
                </p>
              </div>
            )}

            {/* PARTICIPANTS */}
            {meetingMinutes.attendees && (
              <div className="bg-white rounded-2xl p-8 shadow-md border border-slate-200">
                <h4 className="text-2xl font-bold mb-4 text-slate-900">
                  Participants
                </h4>
                <div className="flex flex-wrap gap-3">
                  {meetingMinutes.attendees.map((attendee, idx) => (
                    <span
                      key={idx}
                      className="bg-purple-100 text-purple-700 px-5 py-2 rounded-full font-semibold text-sm"
                    >
                      {attendee}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* KEY POINTS */}
            {meetingMinutes.keyPoints &&
              meetingMinutes.keyPoints.length > 0 && (
                <div className="bg-white rounded-2xl p-8 shadow-md border border-slate-200">
                  <h4 className="text-2xl font-bold mb-4 text-slate-900">
                    Key Points
                  </h4>
                  <div className="space-y-3">
                    {meetingMinutes.keyPoints.map((point, idx) => (
                      <div
                        key={idx}
                        className="flex items-start space-x-3 p-4 bg-emerald-50 rounded-xl"
                      >
                        <div className="w-8 h-8 bg-emerald-500 rounded-full flex items-center justify-center text-white font-bold flex-shrink-0">
                          {idx + 1}
                        </div>
                        <p className="pt-1 text-slate-800">{point}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* DECISIONS */}
            {meetingMinutes.decisions &&
              meetingMinutes.decisions.length > 0 && (
                <div className="bg-white rounded-2xl p-8 shadow-md border border-slate-200">
                  <h4 className="text-2xl font-bold mb-4 text-slate-900">
                    Decisions
                  </h4>
                  <div className="space-y-3">
                    {meetingMinutes.decisions.map((decision, idx) => (
                      <div
                        key={idx}
                        className="flex items-start space-x-3 p-4 bg-blue-50 rounded-xl"
                      >
                        <CheckCircle className="w-6 h-6 text-blue-600 flex-shrink-0 mt-0.5" />
                        <p className="text-slate-800">{decision}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* ACTION ITEMS */}
            {meetingMinutes.actionItems &&
              meetingMinutes.actionItems.length > 0 && (
                <div className="bg-white rounded-2xl p-8 shadow-md border border-slate-200">
                  <h4 className="text-2xl font-bold mb-4 text-slate-900">
                    Action Items
                  </h4>
                  <div className="space-y-3">
                    {meetingMinutes.actionItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-start space-x-3 p-4 bg-orange-50 rounded-xl"
                      >
                        <div className="w-6 h-6 bg-orange-500 rounded-full flex items-center justify-center text-white font-bold text-xs flex-shrink-0">
                          {idx + 1}
                        </div>
                        <div className="flex-1">
                          <p className="font-semibold mb-2 text-slate-900">
                            {item.task}
                          </p>
                          <div className="flex gap-3 text-sm">
                            <span className="text-slate-700">
                              Assignee: {item.assignee}
                            </span>
                            <span className="text-orange-700 font-semibold">
                              Due: {item.deadline}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}
      </main>
    </div>
  );
}
