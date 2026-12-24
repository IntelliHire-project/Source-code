import {
  buildQuestionCsvTemplate,
  parseDelimitedText,
  parseXlsxBuffer,
  mapSpreadsheetRowsToQuestions,
  parseQuestionSpreadsheetFile,
  buildAssessmentsExportCsv,
  buildCandidateResultsExportCsv,
  downloadCsvFile,
} from '../utils/questionImportUtils';

/**
 * Builds a minimal uncompressed ZIP archive (store method 0) for testing .xlsx XML parsing.
 * @param {Array<{ name: string, content: string }>} files
 * @returns {ArrayBuffer}
 */
function buildMockStoredZip(files) {
  const encodeUtf8 = (value) => Uint8Array.from(Buffer.from(String(value), 'utf8'));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach(({ name, content }) => {
    const nameBytes = encodeUtf8(name);
    const dataBytes = encodeUtf8(content);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lhView = new DataView(lh.buffer);
    lhView.setUint32(0, 0x04034b50, true);
    lhView.setUint16(8, 0, true); // store (method 0)
    lhView.setUint32(18, dataBytes.length, true);
    lhView.setUint32(22, dataBytes.length, true);
    lhView.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const ch = new Uint8Array(46 + nameBytes.length);
    const chView = new DataView(ch.buffer);
    chView.setUint32(0, 0x02014b50, true);
    chView.setUint16(10, 0, true); // store
    chView.setUint32(20, dataBytes.length, true);
    chView.setUint32(24, dataBytes.length, true);
    chView.setUint16(28, nameBytes.length, true);
    chView.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, dataBytes);
    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  });

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, offset, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  [...localParts, ...centralParts, eocd].forEach((chunk) => {
    out.set(chunk, pos);
    pos += chunk.length;
  });
  return out.buffer;
}

describe('questionImportUtils', () => {
  test('buildQuestionCsvTemplate round-trips cleanly into valid MCQ, Short Answer, and Coding payloads', () => {
    const csv = buildQuestionCsvTemplate();
    const rows = parseDelimitedText(csv);
    const result = mapSpreadsheetRowsToQuestions(rows);

    expect(result.validCount).toBe(3);
    expect(result.invalidCount).toBe(0);
    expect(result.parsedRows[0].payload).toMatchObject({
      type: 'Multiple Choice',
      section: 'Section 2: Technical Concepts',
      correctIndex: 3,
      evalMode: 'Automatic',
      options: ['GET', 'PUT', 'DELETE', 'POST'],
    });
    expect(result.parsedRows[1].payload).toMatchObject({
      type: 'Short Answer',
      evalMode: 'Manual',
      points: 15,
    });
    expect(result.parsedRows[2].payload).toMatchObject({
      type: 'Coding',
      section: 'Section 3: Coding & Problem Solving',
      language: 'JavaScript',
      points: 20,
    });
  });

  test('parseDelimitedText handles UTF-8 BOM, semicolons, quoted commas, and multiline cells', () => {
    const csvText =
      '\uFEFF"Prompt";"Type";"Option A";"Option B";"Correct Answer";"Points"\n' +
      '"Line 1\nLine ""2""";"MCQ";"First;One";"Second";"B";"15"';

    const rows = parseDelimitedText(csvText);
    const { parsedRows, validCount } = mapSpreadsheetRowsToQuestions(rows);

    expect(validCount).toBe(1);
    expect(parsedRows[0].payload.prompt).toBe('Line 1\nLine "2"');
    expect(parsedRows[0].payload.correctIndex).toBe(1);
    expect(parsedRows[0].payload.points).toBe(15);
  });

  test('mapSpreadsheetRowsToQuestions isolates invalid rows with clear error reasons', () => {
    const rows = [
      ['Prompt', 'Type', 'Option A', 'Option B', 'Correct Answer', 'Points'],
      ['Valid Question', 'MCQ', 'Yes', 'No', 'A', '10'],
      ['', 'Short Answer', '', '', '', '10'],
      ['Bad MCQ', 'MCQ', 'Only One', '', 'C', '200'],
    ];

    const result = mapSpreadsheetRowsToQuestions(rows);
    expect(result.validCount).toBe(1);
    expect(result.invalidCount).toBe(2);
    expect(result.parsedRows[1].errors).toContain('Question prompt or title is required.');
    expect(result.parsedRows[2].errors).toContain('Multiple Choice questions require at least 2 options.');
    expect(result.parsedRows[2].errors).toContain('Points must be between 1 and 100.');
  });

  test('parseXlsxBuffer extracts worksheet cells with sharedStrings and sparse column indices', async () => {
    const buffer = buildMockStoredZip([
      {
        name: 'xl/workbook.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Questions" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/sharedStrings.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><sst><si><t>Prompt</t></si><si><t>Type</t></si><si><t>Points</t></si><si><t>Explain REST APIs</t></si><si><t>Short Answer</t></si></sst>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
          '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2"><v>25</v></c></row>' +
          '</sheetData></worksheet>',
      },
    ]);

    const matrix = await parseXlsxBuffer(buffer);
    const result = mapSpreadsheetRowsToQuestions(matrix);

    expect(result.validCount).toBe(1);
    expect(result.parsedRows[0].payload).toMatchObject({
      prompt: 'Explain REST APIs',
      type: 'Short Answer',
      points: 25,
    });
  });

  test('parseQuestionSpreadsheetFile rejects legacy binary .xls workbooks cleanly', async () => {
    const xlsFile = {
      name: 'questions.xls',
      size: 128,
      arrayBuffer: async () => new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer,
    };

    await expect(parseQuestionSpreadsheetFile(xlsFile)).rejects.toThrow(/save as \.xlsx or \.csv/i);
  });

  test('buildAssessmentsExportCsv and buildCandidateResultsExportCsv serialize rows safely and neutralize formula injection', () => {
    const assessCsv = buildAssessmentsExportCsv([
      {
        assessmentCode: 'A-1001',
        name: '=SUM(A1)',
        vacancy: 'Senior Engineer, React',
        duration: 90,
        passing: 70,
        totalQ: 5,
        invited: 1,
        status: 'Active',
      },
    ]);
    const assessRows = parseDelimitedText(assessCsv);
    expect(assessRows).toHaveLength(2);
    expect(assessRows[0]).toEqual([
      'Code',
      'Assessment Name',
      'Linked Vacancy',
      'Duration (min)',
      'Passing Score (%)',
      'Questions',
      'Invited',
      'Status',
    ]);
    expect(assessRows[1][0]).toBe('A-1001');
    expect(assessRows[1][1]).toBe("'=SUM(A1)");
    expect(assessRows[1][2]).toBe('Senior Engineer, React');

    const resultsCsv = buildCandidateResultsExportCsv([
      {
        id: 'SUB-101',
        name: 'Alex Rivera',
        role: 'Frontend',
        completedDate: 'Dec 23, 2026',
        autoScore: 85,
        manualStatus: 'Needs Grading',
        finalScore: null,
        recommendation: 'Pending',
      },
    ]);
    const resultRows = parseDelimitedText(resultsCsv);
    expect(resultRows[1]).toEqual([
      'SUB-101',
      'Alex Rivera',
      'Frontend',
      'Dec 23, 2026',
      '85',
      'Needs Grading',
      'Pending',
      'Pending',
    ]);
  });

  test('downloadCsvFile creates a UTF-8 BOM Blob URL, clicks download link, and revokes object URL', () => {
    const createObjectURL = jest.fn(() => 'blob:mock-csv');
    const revokeObjectURL = jest.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    downloadCsvFile('report.csv', 'Col1,Col2\r\n1,2');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-csv');
    clickSpy.mockRestore();
  });
});
