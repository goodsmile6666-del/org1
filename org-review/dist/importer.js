import {normalizeGrades} from './request-grades.js';
// XLSX is an OPC/ZIP package. Read the relevant XML parts entirely on-device.
// Only populated cells are retained. Formatting-only rows may extend far below the table.
const decoder = new TextDecoder("utf-8", { fatal: true });
const maxBytes = 128 * 1024 * 1024;
const limitError = "파일이 처리 가능한 크기를 초과합니다. 부처별로 나누어 가져오세요.";

export function zipEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end < bytes.length - 65557) throw new Error("유효한 XLSX 압축 파일이 아닙니다.");
  const files = new Map();
  let offset = view.getUint32(end + 16, true);
  let expanded = 0;
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("XLSX 파일 목록을 읽을 수 없습니다.");
    const nameSize = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameSize));
    const size = view.getUint32(offset + 24, true);
    expanded += size;
    if (expanded > maxBytes) throw new Error(limitError);
    files.set(name, {
      size, compressed: view.getUint32(offset + 20, true), method: view.getUint16(offset + 10, true),
      offset: view.getUint32(offset + 42, true)
    });
    offset += 46 + nameSize + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  async function xml(name) {
    const part = files.get(name);
    if (!part) throw new Error("파일에서 " + name + "을(를) 찾을 수 없습니다.");
    const at = part.offset;
    if (view.getUint32(at, true) !== 0x04034b50) throw new Error("XLSX 파일 구조가 손상되었습니다.");
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const packed = bytes.subarray(start, start + part.compressed);
    let data = packed;
    if (part.method === 8) {
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      data = new Uint8Array(part.size);
      let written = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (written + value.length > part.size) {
          await reader.cancel();
          throw new Error(limitError);
        }
        data.set(value, written);
        written += value.length;
      }
      if (written !== part.size) throw new Error("XLSX 압축 해제 중 크기가 일치하지 않습니다.");
    } else if (part.method !== 0) throw new Error("지원하지 않는 XLSX 압축 형식입니다.");
    const doc = new DOMParser().parseFromString(decoder.decode(data), "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error(name + " XML 형식이 올바르지 않습니다.");
    return doc;
  }
  return { files, xml };
}

function colNumber(label) {
  let n = 0;
  for (const char of label) n = n * 26 + char.charCodeAt(0) - 64;
  return n;
}
function colName(n) {
  let name = "";
  while (n > 0) {
    n--;
    name = String.fromCharCode(65 + n % 26) + name;
    n = Math.floor(n / 26);
  }
  return name;
}
const tags = (node, tag) => node.getElementsByTagNameNS("*", tag);
const clean = value => String(value ?? "").trim();
const hex = (buf) => [...new Uint8Array(buf)].map(n => n.toString(16).padStart(2, "0")).join("");
const digest = async bytes => hex(await crypto.subtle.digest("SHA-256", bytes));
function richText(node) {
  // Exclude phonetic annotations, which are independent of the cell's value.
  return [...tags(node, "t")].filter(t => t.parentElement.localName !== "rPh").map(t => t.textContent).join("");
}

// Shared A1 formulas in the template have one anchor and many relative followers.
// Quoted strings, quoted sheet names and structured/external references stay literal.
function shiftedFormula(base, column, row) {
  const tokens = /"(?:""|[^"])*"|'(?:''|[^'])*'|\[[^\]]*\]|(?<![A-Za-z\d_.])(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)(?![A-Za-z\d_.(!])/g;
  return base.formula.replace(tokens, (token, absC, c, absR, r) => {
    if (!c) return token;
    const newC = colNumber(c) + (absC ? 0 : column - base.column);
    const newR = Number(r) + (absR ? 0 : row - base.row);
    return newC > 0 && newR > 0 ? absC + colName(newC) + absR + newR : "#REF!";
  });
}

function readSheet(name, doc, strings) {
  const rows = [];
  const shared = new Map();
  const followers = [];
  let columns = 0;
  const sheetData = tags(doc, "sheetData")[0];
  if (!sheetData) throw new Error(name + " 시트에서 셀 데이터를 읽을 수 없습니다.");
  for (const row of sheetData.children) {
    const n = Number(row.getAttribute("r"));
    const cells = {};
    const formulas = {};
    let hasData = false;
    for (const cell of row.children) {
      if (!cell.firstElementChild || cell.localName !== "c") continue;
      const letter = /^([A-Z]+)\d+$/.exec(cell.getAttribute("r"))?.[1];
      if (!letter) continue;
      const type = cell.getAttribute("t");
      let value = null;
      let formulaNode;
      for (const child of cell.children) {
        if (child.localName === "f") formulaNode = child;
        else if (child.localName === "is") value = richText(child);
        else if (child.localName === "v" && child.textContent !== "") {
          const raw = child.textContent;
          if (type === "s") value = strings[Number(raw)];
          else if (type === "b") value = raw === "1";
          else value = !type || type === "n" ? Number(raw) : raw;
        }
      }
      if (!formulaNode && value == null) continue;
      const column = colNumber(letter);
      if (formulaNode) {
        const expression = formulaNode.textContent;
        const group = formulaNode.getAttribute("si");
        if (formulaNode.getAttribute("t") === "shared") {
          if (expression) shared.set(group, { formula: expression, column, row: n });
          else followers.push({ formulas, letter, group, column, row: n });
        }
        if (expression) formulas[letter] = "=" + expression;
      }
      columns = Math.max(columns, column);
      cells[letter] = value ?? null;
      hasData = true;
    }
    if (hasData) rows.push({ n, cells, formulas });
  }
  for (const item of followers) {
    const base = shared.get(item.group);
    if (!base) throw new Error(name + " 시트의 공유 수식 기준 셀이 없습니다.");
    item.formulas[item.letter] = "=" + shiftedFormula(base, item.column, item.row);
  }
  return { name, columns, rows };
}

const stages = [
  {
    org: "P", staff: "Y", orgParts: "Q R S T U", orgName: "X", note: "CB", changes: "BT BU BV BW BX",
    categories: "Z AA AL AO AQ AU AX BF BG BR BS", start: "P", end: "CC"
  }, {
    org: "CD", staff: "CQ", orgParts: "CE CF CG CH CI", orgName: "CJ", note: "ES", changes: "EK EL EM EN EO",
    categories: "CR CS DD DG DK - DO DW DX EI EJ", start: "CD", end: "ET"
  }, {
    org: "EU", staff: "FH", orgParts: "EV EW EX EY EZ", orgName: "FA", note: "HM", changes: "HE HF HG HH HI",
    categories: "FI FJ FU FX GB GF GI GQ GR HC HD", start: "EU", end: "HN"
  }
];
const staffKinds = ["정무직", "일반직", "연구지도직", "전문임기제", "전문경력관", "전문직공무원", "교육전문직 및 교원", "검사", "경찰 및 소방", "경호직", "외무직"];
const orgKinds = ["고위가(실)", "고위나(국)", "4급", "5급", "6급이하"];
const changeKinds = ["직급조정", "직렬조정", "직종조정", "재배치", "이체"];
function hasRoundInput(row, stage) {
  return Object.keys(row.cells).some(c => {
    const i = colNumber(c);
    return i >= colNumber(stage.start) && i <= colNumber(stage.end) && !row.formulas[c] && clean(row.cells[c]) !== "";
  });
}

// Insist on a cached total or evaluate the template's row-local sum. Never treat a
// missing cache on an unsupported formula, an Excel error or nonnumeric text as zero.
function readNumber(row, col, chain = new Set()) {
  const value = row.cells[col];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (clean(value) !== "" && Number.isFinite(Number(value))) return Number(value);
  // Paired adjustments (±1 / ±2) are text in the source. Excel's net SUM
  // excludes them. Preserve the notation separately in breakdown.adjustments.
  if (/^±\s*\d+$/.test(clean(value))) return 0;
  const formula = row.formulas[col];
  if (!formula && clean(value) === "") return 0;
  if (formula && value == null && !chain.has(col)) {
    const next = new Set(chain).add(col);
    const compact = formula.replace(/[\s$]/g, "").toUpperCase();
    const sum = /^=SUM\(([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?\)$/.exec(compact);
    if (sum && Number(sum[2]) === row.n && (!sum[4] || Number(sum[4]) === row.n)) {
      let total = 0;
      for (let i = colNumber(sum[1]); i <= colNumber(sum[3] || sum[1]); i++) total += readNumber(row, colName(i), next);
      return total;
    }
    const refs = compact.slice(1).split("+").map(term => /^([A-Z]+)(\d+)$/.exec(term));
    if (refs.every(ref => ref && Number(ref[2]) === row.n)) return refs.reduce((v, ref) => v + readNumber(row, ref[1], next), 0);
  }
  throw new Error("원본자료 " + col + row.n + " 셀의 수치를 확인하고 Excel에서 다시 계산·저장해 주세요.");
}

function groupValues(row, columns, names) {
  const values = {};
  columns.split(" ").forEach((col, i) => {
    if (col === "-") return;
    const value = readNumber(row, col);
    if (value !== 0) values[names[i]] = value;
  });
  return values;
}
function breakdown(row, stage, subheaders) {
  const grades = {};
  const categories = stage.categories.split(" ");
  categories.forEach((start, i) => {
    if (start === "-") return;
    const next = categories.slice(i + 1).find(c => c !== "-");
    const stop = next || stage.changes.split(" ")[0];
    for (let n = colNumber(start) + 1; n < colNumber(stop); n++) {
      const c = colName(n);
      const value = readNumber(row, c);
      if (value !== 0) grades[staffKinds[i] + " · " + (clean(subheaders[c]).replace(/\s+/g, " ") || c)] = value;
    }
  });
  const adjustments = {};
  stage.orgParts.split(" ").forEach((col, i) => {
    if (/^±\s*\d+$/.test(clean(row.cells[col]))) adjustments[orgKinds[i]] = clean(row.cells[col]);
  });
  return {
    staff: groupValues(row, stage.categories, staffKinds), org: groupValues(row, stage.orgParts, orgKinds),
    changes: groupValues(row, stage.changes, changeKinds), orgName: clean(row.cells[stage.orgName]), grades:normalizeGrades(grades), adjustments
  };
}
function validateTemplate(sheet) {
  const headers = sheet.rows.find(r => r.n === 5)?.cells || {};
  const expected = { A: "연번", C: "번호", D: "부처명", J: "요구내용", P: "기구합계", Y: "정원합계", CD: "기구합계", CQ: "정원합계", EU: "기구합계", FH: "정원합계" };
  for (const [col, label] of Object.entries(expected)) {
    if (clean(headers[col]).replace(/\s+/g, "") !== label) {
      throw new Error("지원하는 정기직제 양식과 머리글이 다릅니다. 원본자료 " + col + "5 (" + label + ")을 확인해 주세요.");
    }
  }
}
async function normalize(sheets, name, fingerprint) {
  const original = sheets.find(s => s.name.trim() === "원본자료");
  if (!original) throw new Error("원본자료 시트가 포함된 정기직제 XLSX 파일을 선택하세요.");
  validateTemplate(original);
  const year = Number(/(\d{4})\s*년/.exec(clean(original.rows.find(r => r.n === 1)?.cells.A))?.[1]);
  if (!year) throw new Error("원본자료 A1 제목에 요구 연도(예: 2027년)를 입력해 주세요.");
  const ministries = new Map();
  const ministrySheet = sheets.find(s => s.name.trim() === "부처구분");
  for (const row of ministrySheet?.rows || []) {
    if (row.n > 1 && clean(row.cells.A) && clean(row.cells.B)) ministries.set(clean(row.cells.A), clean(row.cells.B));
  }
  const subheaders = original.rows.find(r => r.n === 6)?.cells || {};
  const records = [];
  const ids = new Set();
  for (const row of original.rows) {
    if (row.n <= 7) continue;
    const cells = row.cells;
    const serial = clean(cells.A);
    const title = clean(cells.J);
    if ((!serial && !title) || /^(?:총계|합계|소계)$/.test(title)) continue;
    if (!serial || !title) throw new Error("원본자료 " + row.n + "행의 연번 또는 요구내용이 비어 있습니다.");
    const ministryCode = clean(cells.C);
    const ministry = clean(cells.D) || ministries.get(ministryCode);
    if (!ministry) throw new Error("원본자료 " + row.n + "행의 부처명 또는 부처구분의 부처번호를 확인해 주세요.");
    const key = JSON.stringify([year, ministryCode || ministry, serial]);
    const id = "xls-" + await digest(new TextEncoder().encode(key));
    if (ids.has(id)) throw new Error("같은 연도·부처의 연번이 중복됩니다. 원본자료 " + row.n + "행을 확인해 주세요.");
    ids.add(id);
    const reviews = [];
    for (const [round, stage] of stages.entries()) {
      if (round === 0 || !hasRoundInput(row, stage)) continue;
      reviews.push({
        round, label: round === 1 ? "1차 검토" : "재검토", decision: "", note: clean(cells[stage.note]),
        org: readNumber(row, stage.org), staff: readNumber(row, stage.staff), breakdown: breakdown(row, stage, subheaders)
      });
    }
    records.push({
      id, year, ministry, ministryCode, title, serial, sourceRow: row.n, office: clean(cells.B), unit: clean(cells.E),
      responsibleAgency: clean(cells.F), responsibleType: clean(cells.G), type: clean(cells.H), policy: clean(cells.I),
      policyTheme: clean(cells.K), policySubtheme: clean(cells.L), legalBasis: clean(cells.M),
      theme: clean(cells.N), theme2: clean(cells.O), note: clean(cells.CB), requestedStaff: readNumber(row, "Y"),
      requestedOrg: readNumber(row, "P"), breakdown: breakdown(row, stages[0], subheaders), reviews
    });
  }
  if (!records.length) throw new Error("원본자료에서 가져올 요구 행을 찾을 수 없습니다.");
  return { fingerprint, name, year, records, sheets };
}

export async function parseWorkbook(file) {
  if (!file || !/\.xlsx$/i.test(file.name)) throw new Error(".xlsx 형식의 파일을 선택하세요.");
  if (file.size > 32 * 1024 * 1024) throw new Error(limitError);
  const buffer = await file.arrayBuffer();
  const fingerprint = await digest(buffer);
  const zip = zipEntries(buffer);
  const workbook = await zip.xml("xl/workbook.xml");
  const rels = await zip.xml("xl/_rels/workbook.xml.rels");
  const parts = new Map();
  let stringPart;
  for (const rel of tags(rels, "Relationship")) {
    if (rel.getAttribute("TargetMode") === "External") continue;
    const target = new URL(rel.getAttribute("Target"), "https://xlsx.invalid/xl/workbook.xml").pathname.slice(1);
    parts.set(rel.getAttribute("Id"), target);
    if (rel.getAttribute("Type").endsWith("/sharedStrings")) stringPart = target;
  }
  const strings = stringPart ? [...tags(await zip.xml(stringPart), "si")].map(richText) : [];
  const sheets = [];
  for (const node of tags(workbook, "sheet")) {
    const part = parts.get(node.getAttribute("r:id"));
    if (!part || !part.includes("worksheets/")) continue;
    sheets.push(readSheet(node.getAttribute("name"), await zip.xml(part), strings));
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return normalize(sheets, file.name, fingerprint);
}
export const importWorkbook = parseWorkbook;
