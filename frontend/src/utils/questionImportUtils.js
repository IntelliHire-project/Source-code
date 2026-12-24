/**
 * Utilities for parsing CSV and Excel (.xlsx) question sheets and mapping rows
 * into IntelliHire Question Bank API payloads.
 */

const TEMPLATE_HEADERS = [
  'Title',
  'Prompt',
  'Type',
  'Section',
  'Job Role',
  'Difficulty',
  'Points',
  'Skills',
  'Option A',
  'Option B',
  'Option C',
  'Option D',
  'Correct Answer',
  'Explanation',
  'Language',
  'Boilerplate',
  'Rubric',
];

const TEMPLATE_SAMPLE_ROWS = [
  [
    'HTTP Idempotency Basics',
    'Which HTTP method is non-idempotent by specification?',
    'MCQ',
    'Section 2: Technical Concepts',
    'Software Engineer',
    'Easy',
    '10',
    'HTTP, REST, Backend',
    'GET',
    'PUT',
    'DELETE',
    'POST',
    'D',
    'POST creates new resources on repeated requests whereas GET, PUT, and DELETE are idempotent.',
    '',
    '',
    '',
  ],
  [
    'Database Indexing Trade-offs',
    'Explain when you would add a composite index and what write-performance trade-offs exist.',
    'Short Answer',
    'Section 2: Technical Concepts',
    'Software Engineer',
    'Medium',
    '15',
    'SQL, PostgreSQL, Performance',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    'Mention leftmost prefix matching and insert/update maintenance cost.',
  ],
  [
    'Valid Anagram Check',
    'Write a function that returns true if two strings are anagrams of each other.',
    'Coding',
    'Section 3: Coding & Problem Solving',
    'Software Engineer',
    'Medium',
    '20',
    'Algorithms, Strings',
    '',
    '',
    '',
    '',
    '',
    '',
    'JavaScript',
    'function isAnagram(s, t) {\n  // Your code here\n  return false;\n}',
    'O(n) frequency map comparison.',
  ],
];

const csvCell = (val) => {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
};

/**
 * Formats headers and rows into an RFC-4180 CRLF CSV string.
 * @param {string[]} headers
 * @param {Array<Array<*>>} rows
 * @returns {string}
 */
export const buildCsvContent = (headers = [], rows = []) =>
  [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');

/**
 * Triggers a browser file download for UTF-8 CSV content (with BOM for Excel compatibility).
 * @param {string} filename
 * @param {string} csvContent
 */
export const downloadCsvFile = (filename, csvContent) => {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return;
  }
  const contentWithBom = String(csvContent || '').startsWith('\uFEFF')
    ? String(csvContent)
    : `\uFEFF${csvContent || ''}`;
  const blob = new Blob([contentWithBom], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename || 'export.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Generates a ready-to-edit CSV template compatible with Excel and IntelliHire Question Bank import.
 * @returns {string}
 */
export const buildQuestionCsvTemplate = () =>
  buildCsvContent(TEMPLATE_HEADERS, TEMPLATE_SAMPLE_ROWS);

/**
 * Serializes recruiter assessments into a CSV report matching the Assessments tab columns.
 * @param {Array} [assessments=[]]
 * @returns {string}
 */
export const buildAssessmentsExportCsv = (assessments = []) => {
  const headers = [
    'Code',
    'Assessment Name',
    'Linked Vacancy',
    'Duration (min)',
    'Passing Score (%)',
    'Questions',
    'Invited',
    'Status',
  ];

  const rows = assessments.map((a) => [
    a.assessmentCode || a.id || '',
    a.name || a.title || '',
    a.vacancy || a.jobRole || a.role || '',
    a.duration ?? '',
    a.passing ?? a.passingScore ?? '',
    a.totalQ ?? a.questionsCount ?? (Array.isArray(a.questions) ? a.questions.length : 0),
    a.invited ?? 0,
    a.status || 'Draft',
  ]);

  return buildCsvContent(headers, rows);
};

/**
 * Serializes candidate submission summaries into a CSV report matching Candidate Results columns.
 * @param {Array} [candidates=[]]
 * @returns {string}
 */
export const buildCandidateResultsExportCsv = (candidates = []) => {
  const headers = [
    'Submission ID',
    'Candidate Name',
    'Applied Role',
    'Completed Date',
    'Auto Score (%)',
    'Review Status',
    'Final Score (%)',
    'Recommendation',
  ];

  const rows = candidates.map((c) => [
    c.id || '',
    c.name || '',
    c.role || '',
    c.completedDate || '',
    c.autoScore ?? '',
    c.manualStatus || '',
    c.finalScore != null ? c.finalScore : 'Pending',
    c.recommendation || 'Pending',
  ]);

  return buildCsvContent(headers, rows);
};

/**
 * Detects the most likely column delimiter (, ; or tab) on the first non-empty line.
 * @param {string} text
 * @returns {string}
 */
const detectDelimiter = (text) => {
  const firstLine = String(text || '').split(/\r?\n/).find((l) => l.trim()) || '';
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  let tabs = 0;

  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
      else if (ch === '\t') tabs += 1;
    }
  }

  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas) return ';';
  return ',';
};

/**
 * Parses RFC-4180 CSV / TSV text (including Excel UTF-8 BOM and multiline quoted cells) into rows.
 * @param {string} rawText
 * @param {string} [forcedDelimiter]
 * @returns {string[][]}
 */
export const parseDelimitedText = (rawText, forcedDelimiter = null) => {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  const delimiter = forcedDelimiter || detectDelimiter(cleaned);
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);

  return rows;
};

/**
 * Converts an Excel cell reference column prefix (e.g. "A", "Z", "AB") to a 0-based column index.
 * @param {string} ref
 * @returns {number}
 */
const colRefToIndex = (ref) => {
  const match = /^([A-Z]+)/i.exec(String(ref || ''));
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
};

const readUint16LE = (view, offset) => view.getUint16(offset, true);
const readUint32LE = (view, offset) => view.getUint32(offset, true);

const decodeUtf8 = (bytes) => {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes);
  }
  let str = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b < 0x80 && b !== 0x25) str += String.fromCharCode(b);
    else str += `%${b.toString(16).padStart(2, '0')}`;
  }
  try {
    return decodeURIComponent(str);
  } catch {
    return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  }
};

/**
 * Reads ZIP Central Directory entries from a Uint8Array without external packages.
 * @param {Uint8Array} bytes
 * @returns {Map<string, { method: number, compressedSize: number, localHeaderOffset: number }>}
 */
const readZipCentralDirectory = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);

  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (readUint32LE(view, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid .xlsx file: ZIP directory structure not found.');
  }

  const totalEntries = readUint16LE(view, eocdOffset + 10);
  const cdOffset = readUint32LE(view, eocdOffset + 16);
  const entries = new Map();

  let cursor = cdOffset;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= bytes.length; idx += 1) {
    if (readUint32LE(view, cursor) !== 0x02014b50) break;
    const method = readUint16LE(view, cursor + 10);
    const compressedSize = readUint32LE(view, cursor + 20);
    const fileNameLen = readUint16LE(view, cursor + 28);
    const extraLen = readUint16LE(view, cursor + 30);
    const commentLen = readUint16LE(view, cursor + 32);
    const localHeaderOffset = readUint32LE(view, cursor + 42);
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + fileNameLen);
    const name = decodeUtf8(nameBytes).replace(/^\/+/, '');

    entries.set(name, { method, compressedSize, localHeaderOffset });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
};

/**
 * Extracts and decompresses a single UTF-8 file from a ZIP archive.
 * @param {Uint8Array} bytes
 * @param {Map} entries
 * @param {string} targetPath
 * @returns {Promise<string|null>}
 */
const extractZipTextEntry = async (bytes, entries, targetPath) => {
  const entry = entries.get(targetPath.replace(/^\/+/, ''));
  if (!entry) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lh = entry.localHeaderOffset;
  if (readUint32LE(view, lh) !== 0x04034b50) {
    throw new Error(`Invalid .xlsx ZIP header for ${targetPath}.`);
  }

  const fileNameLen = readUint16LE(view, lh + 26);
  const extraLen = readUint16LE(view, lh + 28);
  const dataStart = lh + 30 + fileNameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.method === 0) {
    return decodeUtf8(compressed);
  }

  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot decompress .xlsx files directly. Please export as CSV (.csv) from Excel and import again.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    return new Response(stream).text();
  }

  throw new Error(`Unsupported compression method (${entry.method}) in .xlsx file.`);
};

/**
 * Parses an XML string into DOM Document safely.
 * @param {string} xmlText
 * @returns {Document}
 */
const parseXml = (xmlText) => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Malformed XML inside Excel (.xlsx) workbook.');
  }
  return doc;
};

/**
 * Parses sharedStrings, workbook relationships, and the first worksheet from an .xlsx ArrayBuffer.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<string[][]>}
 */
export const parseXlsxBuffer = async (buffer) => {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error('Legacy binary .xls format is not supported. Please save as .xlsx or .csv from Excel and upload again.');
  }

  const entries = readZipCentralDirectory(bytes);

  // Resolve first worksheet path via workbook.xml + workbook.xml.rels
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wbXml = await extractZipTextEntry(bytes, entries, 'xl/workbook.xml');
  const relsXml = await extractZipTextEntry(bytes, entries, 'xl/_rels/workbook.xml.rels');
  if (wbXml && relsXml) {
    const wbDoc = parseXml(wbXml);
    const relsDoc = parseXml(relsXml);
    const firstSheet = wbDoc.getElementsByTagName('sheet')[0] || wbDoc.getElementsByTagNameNS('*', 'sheet')[0];
    const rId = firstSheet?.getAttribute('r:id') || firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');

    if (rId) {
      const rels = Array.from(relsDoc.getElementsByTagName('Relationship'));
      const matchedRel = rels.find((rel) => rel.getAttribute('Id') === rId);
      const target = matchedRel?.getAttribute('Target');
      if (target) {
        sheetPath = target.startsWith('/') ? target.slice(1) : (target.startsWith('xl/') ? target : `xl/${target}`);
      }
    }
  }

  const sharedStrings = [];
  const ssXml = await extractZipTextEntry(bytes, entries, 'xl/sharedStrings.xml');
  if (ssXml) {
    const ssDoc = parseXml(ssXml);
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'));
    siNodes.forEach((si) => {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(tNodes.map((t) => t.textContent || '').join(''));
    });
  }

  const sheetXml = await extractZipTextEntry(bytes, entries, sheetPath);
  if (!sheetXml) {
    throw new Error('Could not find worksheet data inside the .xlsx file.');
  }

  const sheetDoc = parseXml(sheetXml);
  const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'));
  const matrix = [];

  rowNodes.forEach((rowNode) => {
    const rowValues = [];
    const cellNodes = Array.from(rowNode.getElementsByTagName('c'));
    let fallbackColIdx = 0;

    cellNodes.forEach((cellNode) => {
      const ref = cellNode.getAttribute('r');
      const colIdx = ref ? colRefToIndex(ref) : fallbackColIdx;
      fallbackColIdx = colIdx + 1;
      if (colIdx < 0) return;

      const cellType = cellNode.getAttribute('t') || '';
      let value = '';

      if (cellType === 'inlineStr') {
        const tNodes = Array.from(cellNode.getElementsByTagName('t'));
        value = tNodes.map((t) => t.textContent || '').join('');
      } else {
        const vNode = cellNode.getElementsByTagName('v')[0];
        const rawVal = vNode ? (vNode.textContent || '') : '';
        if (cellType === 's') {
          const ssIndex = parseInt(rawVal, 10);
          value = Number.isInteger(ssIndex) && sharedStrings[ssIndex] !== undefined ? sharedStrings[ssIndex] : '';
        } else if (cellType === 'b') {
          value = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawVal;
        }
      }

      rowValues[colIdx] = value;
    });

    for (let c = 0; c < rowValues.length; c += 1) {
      if (rowValues[c] === undefined) rowValues[c] = '';
    }

    if (rowValues.some((v) => String(v).trim() !== '')) {
      matrix.push(rowValues);
    }
  });

  return matrix;
};

const normalizeHeaderKey = (header) =>
  String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const HEADER_ALIASES = {
  title: 'title',
  questiontitle: 'title',
  name: 'title',
  prompt: 'prompt',
  question: 'prompt',
  questiontext: 'prompt',
  snippet: 'prompt',
  text: 'prompt',
  body: 'prompt',
  type: 'type',
  questiontype: 'type',
  section: 'section',
  category: 'category',
  role: 'jobRole',
  jobrole: 'jobRole',
  position: 'jobRole',
  difficulty: 'difficulty',
  level: 'difficulty',
  points: 'points',
  marks: 'points',
  score: 'points',
  skills: 'skills',
  skill: 'skills',
  tags: 'skills',
  options: 'options',
  optiona: 'optionA',
  option1: 'optionA',
  a: 'optionA',
  optionb: 'optionB',
  option2: 'optionB',
  b: 'optionB',
  optionc: 'optionC',
  option3: 'optionC',
  c: 'optionC',
  optiond: 'optionD',
  option4: 'optionD',
  d: 'optionD',
  optione: 'optionE',
  option5: 'optionE',
  e: 'optionE',
  correctanswer: 'correctAnswer',
  correct: 'correctAnswer',
  correctoption: 'correctAnswer',
  correctindex: 'correctAnswer',
  answer: 'correctAnswer',
  explanation: 'explanation',
  language: 'language',
  boilerplate: 'boilerplate',
  startercode: 'boilerplate',
  rubric: 'rubric',
  modelanswer: 'modelAnswer',
  evalmode: 'evalMode',
  evaluation: 'evalMode',
  evaluationmode: 'evalMode',
  status: 'status',
};

const normalizeQuestionType = (rawType, hasMcqOptions) => {
  const val = String(rawType || '').trim().toLowerCase();
  if (!val) return hasMcqOptions ? 'Multiple Choice' : 'Short Answer';
  if (['mcq', 'multiple choice', 'multiple-choice', 'choice', 'radio'].includes(val)) {
    return 'Multiple Choice';
  }
  if (['coding', 'code', 'programming', 'algorithm'].includes(val)) {
    return 'Coding';
  }
  if (['short answer', 'short', 'text', 'open ended', 'open-ended', 'essay', 'descriptive'].includes(val)) {
    return 'Short Answer';
  }
  return null;
};

const normalizeSectionName = (rawSection, resolvedType) => {
  const val = String(rawSection || '').trim().toLowerCase();
  if (val) {
    if (val.includes('aptitude') || val.includes('general') || val === '1' || val.includes('section 1')) {
      return 'Section 1: General & Aptitude';
    }
    if (val.includes('coding') || val.includes('problem') || val === '3' || val.includes('section 3')) {
      return 'Section 3: Coding & Problem Solving';
    }
    if (val.includes('technical') || val === '2' || val.includes('section 2')) {
      return 'Section 2: Technical Concepts';
    }
  }
  return resolvedType === 'Coding' ? 'Section 3: Coding & Problem Solving' : 'Section 2: Technical Concepts';
};

const normalizeDifficultyLevel = (rawDiff) => {
  const val = String(rawDiff || '').trim().toLowerCase();
  if (!val) return 'Medium';
  if (val === 'easy') return 'Easy';
  if (val === 'medium' || val === 'mid' || val === 'intermediate') return 'Medium';
  if (val === 'hard' || val === 'difficult' || val === 'advanced') return 'Hard';
  return 'Medium';
};

const normalizeEvalMode = (rawEval, resolvedType) => {
  const val = String(rawEval || '').trim().toLowerCase();
  if (!val) {
    return resolvedType === 'Multiple Choice' ? 'Automatic' : 'Manual';
  }
  if (val.includes('auto')) return 'Automatic';
  if (val.includes('manual')) return 'Manual';
  return resolvedType === 'Multiple Choice' ? 'Automatic' : 'Manual';
};

const resolveMcqOptions = (record) => {
  const separate = [
    record.optionA,
    record.optionB,
    record.optionC,
    record.optionD,
    record.optionE,
  ]
    .map((o) => String(o ?? '').trim())
    .filter(Boolean);

  if (separate.length > 0) return separate;

  if (record.options) {
    return String(record.options)
      .split(/\s*\|\s*|\s*;\s*|\r?\n/)
      .map((o) => o.trim())
      .filter(Boolean);
  }

  return [];
};

const resolveCorrectIndex = (rawCorrect, options) => {
  const raw = String(rawCorrect ?? '').trim();
  if (!raw) return { index: 0, error: null };

  // Check letter label: A, B, C, D, E (or "Option B")
  const letterMatch = /^(?:option\s+)?([A-E])$/i.exec(raw);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return { index: idx, error: null };
    }
    return { index: 0, error: `Correct answer "${raw}" exceeds available options.` };
  }

  // Exact option text match
  const textIdx = options.findIndex((opt) => opt.toLowerCase() === raw.toLowerCase());
  if (textIdx !== -1) {
    return { index: textIdx, error: null };
  }

  // Numeric (0-based or 1-based)
  if (/^\d+$/.test(raw)) {
    const num = parseInt(raw, 10);
    if (num >= 0 && num < options.length) {
      return { index: num, error: null };
    }
    if (num === options.length && options.length > 0) {
      return { index: num - 1, error: null };
    }
    return { index: 0, error: `Correct answer index "${raw}" is out of range.` };
  }

  return { index: 0, error: `Unrecognized correct answer "${raw}". Use A–D or exact option text.` };
};

/**
 * Validates and converts 2D spreadsheet rows (header row + data rows) into Question Bank payloads.
 * @param {string[][]} rows
 * @returns {{ parsedRows: Array<{ rowNumber: number, valid: boolean, errors: string[], preview: object, payload: object|null }>, validCount: number, invalidCount: number }}
 */
export const mapSpreadsheetRowsToQuestions = (rows) => {
  if (!Array.isArray(rows) || rows.length < 2) {
    return { parsedRows: [], validCount: 0, invalidCount: 0 };
  }

  const headers = rows[0].map((h) => HEADER_ALIASES[normalizeHeaderKey(h)] || null);
  const parsedRows = [];

  for (let r = 1; r < rows.length; r += 1) {
    const rawRow = rows[r];
    if (!Array.isArray(rawRow) || !rawRow.some((cell) => String(cell ?? '').trim() !== '')) {
      continue;
    }

    const record = {};
    headers.forEach((fieldKey, cIdx) => {
      if (!fieldKey) return;
      record[fieldKey] = rawRow[cIdx] !== undefined ? String(rawRow[cIdx]).trim() : '';
    });

    const errors = [];
    const promptText = record.prompt || record.title || '';
    const titleText = record.title || promptText;
    if (!promptText) {
      errors.push('Question prompt or title is required.');
    }

    const options = resolveMcqOptions(record);
    const resolvedType = normalizeQuestionType(record.type, options.length >= 2);
    if (!resolvedType) {
      errors.push(`Unsupported question type "${record.type}". Use MCQ, Short Answer, or Coding.`);
    }

    let correctIndex = 0;
    if (resolvedType === 'Multiple Choice') {
      if (options.length < 2) {
        errors.push('Multiple Choice questions require at least 2 options.');
      } else {
        const resolved = resolveCorrectIndex(record.correctAnswer, options);
        if (resolved.error) errors.push(resolved.error);
        correctIndex = resolved.index;
      }
    }

    const rawPoints = record.points !== undefined && record.points !== '' ? Number(record.points) : 10;
    if (!Number.isFinite(rawPoints) || rawPoints < 1 || rawPoints > 100) {
      errors.push('Points must be between 1 and 100.');
    }

    const finalType = resolvedType || 'Short Answer';
    const section = normalizeSectionName(record.section, finalType);
    const difficulty = normalizeDifficultyLevel(record.difficulty);
    const evalMode = normalizeEvalMode(record.evalMode, finalType);
    const jobRole = record.jobRole || 'Software Engineer';
    const skills = record.skills
      ? record.skills.split(/[,;|]+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const points = Number.isFinite(rawPoints) ? Math.round(rawPoints) : 10;
    const status = String(record.status || '').trim().toLowerCase() === 'draft' ? 'Draft' : 'Published';

    const payload =
      errors.length === 0
        ? {
            title: titleText,
            prompt: promptText,
            questionText: promptText,
            category: record.category || 'General',
            section,
            jobRole,
            role: jobRole,
            skills,
            difficulty,
            type: finalType,
            questionType: finalType,
            status,
            points,
            evalMode,
            ...(finalType === 'Multiple Choice'
              ? {
                  options,
                  correctIndex,
                  explanation: record.explanation || '',
                }
              : finalType === 'Coding'
                ? {
                    language: record.language || 'JavaScript',
                    boilerplate: record.boilerplate || '',
                  }
                : {
                    modelAnswer: record.modelAnswer || '',
                    rubric: record.rubric || '',
                  }),
          }
        : null;

    parsedRows.push({
      rowNumber: r + 1,
      valid: errors.length === 0,
      errors,
      preview: {
        snippet: promptText || '—',
        type: finalType === 'Multiple Choice' ? 'MCQ' : finalType,
        section,
        jobRole,
        difficulty,
        points,
        evalMode: evalMode === 'Automatic' ? 'Auto-graded' : 'Manual Review',
      },
      payload,
    });
  }

  const validCount = parsedRows.filter((row) => row.valid).length;
  return {
    parsedRows,
    validCount,
    invalidCount: parsedRows.length - validCount,
  };
};

/**
 * Reads an uploaded CSV or Excel (.xlsx) File object and returns mapped question import rows.
 * @param {File} file
 * @returns {Promise<{ parsedRows: Array, validCount: number, invalidCount: number }>}
 */
export const parseQuestionSpreadsheetFile = async (file) => {
  if (!file) {
    throw new Error('Please choose a .csv or .xlsx file to import.');
  }

  const fileName = String(file.name || '').toLowerCase();
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('File exceeds the 10 MB limit.');
  }

  if (fileName.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    const matrix = await parseXlsxBuffer(buffer);
    return mapSpreadsheetRowsToQuestions(matrix);
  }

  if (fileName.endsWith('.xls')) {
    throw new Error('Legacy binary .xls files are not supported. Please save as .xlsx or .csv from Excel and upload again.');
  }

  if (fileName.endsWith('.csv') || fileName.endsWith('.tsv') || fileName.endsWith('.txt')) {
    const text = file.text
      ? await file.text()
      : await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read selected file.'));
          reader.readAsText(file);
        });
    const matrix = parseDelimitedText(text, fileName.endsWith('.tsv') ? '\t' : null);
    return mapSpreadsheetRowsToQuestions(matrix);
  }

  throw new Error('Unsupported file type. Please upload a .csv or .xlsx file.');
};
