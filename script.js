// Configure PDF.js worker
if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

// DOM Elements
const dropzone = document.getElementById("dropzone");
const resumeFileInput = document.getElementById("resumeFile");
const fileStatus = document.getElementById("fileStatus");
const resumeTextArea = document.getElementById("resumeText");
const wordCountLabel = document.getElementById("wordCount");
const jdTextArea = document.getElementById("jdText");
const analyzeBtn = document.getElementById("analyzeBtn");
const resetBtn = document.getElementById("resetBtn");
const sampleBtn = document.getElementById("sampleBtn");
const resultsSection = document.getElementById("resultsSection");

let isScannedPdf = false;

// Common English Stop Words to ignore during keyword extraction
const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when",
  "at", "by", "for", "with", "about", "against", "between", "into",
  "through", "during", "before", "after", "above", "below", "to", "from",
  "up", "down", "in", "out", "on", "off", "over", "under", "again",
  "further", "once", "here", "there", "where", "why", "how", "all", "any",
  "both", "each", "few", "more", "most", "other", "some", "such", "no",
  "nor", "not", "only", "own", "same", "so", "than", "too", "very", "can",
  "will", "just", "should", "now", "are", "is", "was", "were", "be", "been",
  "being", "have", "has", "had", "having", "do", "does", "did", "doing",
  "would", "could", "ought", "of", "as", "we", "our", "you", "your", "their",
  "this", "that", "these", "those", "who", "which", "what", "role", "work",
  "working", "team", "experience", "ability", "strong", "skills", "required",
  "preferred", "including", "using", "across", "within", "years", "year"
]);

// --- File Upload & Drag-and-Drop Handlers ---
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length) {
    handleFile(e.dataTransfer.files[0]);
  }
});

resumeFileInput.addEventListener("change", (e) => {
  if (e.target.files.length) {
    handleFile(e.target.files[0]);
  }
});

resumeTextArea.addEventListener("input", updateWordCount);

function updateWordCount() {
  const words = resumeTextArea.value.trim().split(/\s+/).filter(Boolean);
  wordCountLabel.textContent = `${words.length} WORDS`;
}

// --- Parse PDF, DOCX, or TXT ---
async function handleFile(file) {
  isScannedPdf = false;
  const fileName = file.name;
  const ext = fileName.split(".").pop().toLowerCase();

  fileStatus.textContent = `PARSING: ${fileName.toUpperCase()}`;

  try {
    let extractedText = "";

    if (ext === "pdf") {
      extractedText = await extractTextFromPDF(file);
      if (extractedText.trim().length < 40) {
        isScannedPdf = true;
      }
    } else if (ext === "docx") {
      extractedText = await extractTextFromDOCX(file);
    } else if (ext === "txt") {
      extractedText = await file.text();
    } else {
      alert("Unsupported file format. Please upload a .PDF, .DOCX, or .TXT file.");
      fileStatus.textContent = "INVALID FORMAT";
      return;
    }

    resumeTextArea.value = extractedText.trim();
    updateWordCount();
    fileStatus.textContent = `LOADED: ${fileName.toUpperCase()}`;
  } catch (err) {
    console.error(err);
    fileStatus.textContent = "PARSE ERROR";
    alert("Could not parse the uploaded file. Ensure it is not password-protected or corrupted.");
  }
}

async function extractTextFromPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = "";

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => item.str).join(" ");
    fullText += pageText + "\n\n";
  }
  return fullText;
}

async function extractTextFromDOCX(file) {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}

// --- Keyword & N-Gram Extraction Engine ---
function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractKeywords(jdRaw) {
  const clean = normalizeText(jdRaw);
  const tokens = clean.split(" ").filter((w) => w.length > 1 && !STOP_WORDS.has(w));

  const freqMap = new Map();

  // 1. Single keywords (Unigrams)
  tokens.forEach((word) => {
    freqMap.set(word, (freqMap.get(word) || 0) + 1);
  });

  // 2. Two-word phrases (Bigrams) for domain skills like "financial modeling" or "data analysis"
  const rawWords = clean.split(" ");
  for (let i = 0; i < rawWords.length - 1; i++) {
    const w1 = rawWords[i];
    const w2 = rawWords[i + 1];
    if (w1.length > 2 && w2.length > 2 && !STOP_WORDS.has(w1) && !STOP_WORDS.has(w2)) {
      const bigram = `${w1} ${w2}`;
      freqMap.set(bigram, (freqMap.get(bigram) || 0) + 1.5); // Slight boost for multi-word terms
    }
  }

  // Sort by importance/frequency and return top 30 unique terms
  return Array.from(freqMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map((entry) => entry[0]);
}

// --- ATS Structural & Formatting Checks ---
function runStructureChecks(rawResume) {
  const lower = rawResume.toLowerCase();
  const wordCount = rawResume.trim().split(/\s+/).filter(Boolean).length;

  const hasEmail = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/.test(rawResume);
  const hasPhone = /(\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3,5}[-.\s]?\d{3,5}/.test(rawResume);
  const hasEducation = /\b(education|academic|university|college|b\.tech|bachelor|master|mba|degree)\b/.test(lower);
  const hasSkills = /\b(skills|technical skills|core competencies|technologies|tools)\b/.test(lower);
  const hasExperienceOrProjects = /\b(experience|projects|internship|employment|work history)\b/.test(lower);
  const idealLength = wordCount >= 250 && wordCount <= 950;

  return [
    {
      label: "Selectable Text Layer (Not a Scanned Image PDF)",
      pass: !isScannedPdf && wordCount > 40
    },
    {
      label: "Valid Email Address Detected",
      pass: hasEmail
    },
    {
      label: "Phone Number Detected",
      pass: hasPhone
    },
    {
      label: "Standard 'Education' Section Header Found",
      pass: hasEducation
    },
    {
      label: "Standard 'Skills' Section Header Found",
      pass: hasSkills
    },
    {
      label: `Optimal Resume Length (${wordCount} words; ideal 250–950)`,
      pass: idealLength && hasExperienceOrProjects
    }
  ];
}

// --- Main Scan Execution ---
analyzeBtn.addEventListener("click", () => {
  const resumeRaw = resumeTextArea.value.trim();
  const jdRaw = jdTextArea.value.trim();

  if (!resumeRaw) {
    alert("Please upload a resume file or paste your resume text first.");
    return;
  }
  if (!jdRaw) {
    alert("Please paste a target Job Description to compare against.");
    return;
  }

  // 1. Extract & Compare Keywords
  const jdKeywords = extractKeywords(jdRaw);
  const normalizedResume = ` ${normalizeText(resumeRaw)} `;

  const matched = [];
  const missing = [];

  jdKeywords.forEach((kw) => {
    // Check whole word/phrase boundary match
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|\\s)${escaped}(\\s|$)`, "i");
    if (regex.test(normalizedResume)) {
      matched.push(kw);
    } else {
      missing.push(kw);
    }
  });

  const keywordPercent = jdKeywords.length
    ? Math.round((matched.length / jdKeywords.length) * 100)
    : 0;

  // 2. Structure & Parsing Hygiene Score
  const checks = runStructureChecks(resumeRaw);
  const passedCount = checks.filter((c) => c.pass).length;
  const structurePercent = Math.round((passedCount / checks.length) * 100);

  // 3. Weighted Overall Score (60% Keyword Match + 40% ATS Structure)
  const overallPercent = Math.round(keywordPercent * 0.6 + structurePercent * 0.4);

  // 4. Render Results
  renderDashboard({
    overallPercent,
    keywordPercent,
    matched,
    missing,
    totalKeywords: jdKeywords.length,
    structurePercent,
    checks,
    passedCount
  });
});

function renderDashboard(data) {
  resultsSection.classList.remove("hidden");

  // Scores
  document.getElementById("overallScore").textContent = `${data.overallPercent}%`;
  document.getElementById("overallBar").style.width = `${data.overallPercent}%`;
  document.getElementById("keywordScore").textContent = `${data.keywordPercent}%`;
  document.getElementById("keywordRatio").textContent =
    `${data.matched.length} / ${data.totalKeywords} key terms matched`;
  document.getElementById("structureScore").textContent = `${data.structurePercent}%`;
  document.getElementById("structureMeta").textContent =
    `${data.passedCount} / ${data.checks.length} checks passed`;

  // Verdict Badge
  const verdict = document.getElementById("verdictBadge");
  if (data.overallPercent >= 75) {
    verdict.textContent = "STRONG ATS MATCH";
  } else if (data.overallPercent >= 50) {
    verdict.textContent = "MODERATE — OPTIMIZE KEYWORDS";
  } else {
    verdict.textContent = "LOW MATCH — NEEDS TAILORING";
  }

  // Checklist
  const checklistEl = document.getElementById("checklistContainer");
  checklistEl.innerHTML = data.checks
    .map(
      (item) => `
      <li class="${item.pass ? "check-pass" : "check-fail"}">
        <span class="check-mark">${item.pass ? "[PASS]" : "[FAIL]"}</span>
        <span>${item.label}</span>
      </li>
    `
    )
    .join("");

  // Matched Tags
  document.getElementById("matchedCount").textContent = data.matched.length;
  document.getElementById("matchedKeywords").innerHTML = data.matched.length
    ? data.matched.map((kw) => `<span class="kw-tag kw-matched">${kw}</span>`).join("")
    : `<span class="helper-text">No exact keyword matches found.</span>`;

  // Missing Tags
  document.getElementById("missingCount").textContent = data.missing.length;
  document.getElementById("missingKeywords").innerHTML = data.missing.length
    ? data.missing.map((kw) => `<span class="kw-tag kw-missing">+ ${kw}</span>`).join("")
    : `<span class="helper-text">All top JD keywords are present!</span>`;

  resultsSection.scrollIntoView({ behavior: "smooth" });
}

// --- Sample JD & Reset ---
sampleBtn.addEventListener("click", () => {
  jdTextArea.value = `Business & Financial Analyst (Entry Level)
We are seeking an analytical graduate to join our Strategy & Operations team.
Responsibilities:
- Conduct financial modeling, variance analysis, and budgeting across business units.
- Build automated dashboards using Excel, SQL, and Python to track KPIs.
- Perform market research, competitor benchmarking, and valuation analysis.
- Present data-driven recommendations to senior management and stakeholders.
Requirements:
- Bachelor's degree in Engineering, Finance, Economics, or Business.
- Proficiency in Financial Statement Analysis, Advanced Excel, SQL, and Data Visualization.
- Strong problem-solving, communication, and quantitative aptitude skills.`;
});

resetBtn.addEventListener("click", () => {
  resumeFileInput.value = "";
  resumeTextArea.value = "";
  jdTextArea.value = "";
  fileStatus.textContent = "NO FILE SELECTED";
  wordCountLabel.textContent = "0 WORDS";
  isScannedPdf = false;
  resultsSection.classList.add("hidden");
});