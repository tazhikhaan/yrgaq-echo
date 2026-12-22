// Протокол в виде HTML-таблиц, .docx и .xlsx. Файлы собираются в браузере, без библиотек.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FOOT = () => state.reviewed ? 'Текст отмечен как проверенный врачом. Тестовая версия, вымышленные данные.' : 'Черновик, врач ещё не проверил. Тестовая версия, вымышленные данные.';

function protocolText() {
  return ['ЭХОКАРДИОГРАФИЯ', metaLine().map(r => r.join(': ')).join('\n'),
    ...filledGroups().map(g => g.title.toUpperCase() + '\n' + g.items.map(x => [x.label, x.text, x.unit].join('\t')).join('\n')),
    'ОПИСАНИЕ\n' + (state.description || '—'), 'ЗАКЛЮЧЕНИЕ\n' + (state.conclusion || '—'), FOOT()].join('\n\n');
}
function protocolHtml() {
  const td = (v, w, b) => `<td style="border:1px solid #93a69b;padding:4px 7px;width:${w}${b ? ';background:#e8f2ec;font-weight:bold' : ''}">${esc(v)}</td>`;
  const p = s => `<p>${esc(s || '—').replace(/\n/g, '<br>')}</p>`;
  return `<div style="font-family:Arial,sans-serif;font-size:11pt;color:#000"><h2>Эхокардиография</h2>${p(metaLine().map(r => r.join(': ')).join('; '))}` +
    filledGroups().map(g => `<table style="border-collapse:collapse;width:100%;margin-bottom:10px"><tr>${td(g.title, '60%', 1)}${td('Значение', '20%', 1)}${td('Ед.', '20%', 1)}</tr>${g.items.map(x => `<tr>${td(x.label, '60%')}${td(x.text, '20%')}${td(x.unit, '20%')}</tr>`).join('')}</table>`).join('') +
    `<h3>Описание</h3>${p(state.description)}<h3>Заключение</h3>${p(state.conclusion)}<p><small>${esc(FOOT())}</small></p></div>`;
}

const CRC = Array.from({length: 256}, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i >>> 0; });
async function zip(files, type) {
  const enc = new TextEncoder(), u16 = v => [v & 255, v >>> 8 & 255], u32 = v => [...u16(v & 65535), ...u16(v >>> 16)];
  const body = [], dir = []; let at = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = enc.encode(path), raw = enc.encode(text);
    const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let c = 0xffffffff; for (const b of raw) c = CRC[(c ^ b) & 255] ^ c >>> 8; c = (c ^ 0xffffffff) >>> 0;
    const info = [20, 0, 0, 8, 8, 0, 0, 0, 0x21, 0x5a, ...u32(c), ...u32(data.length), ...u32(raw.length), ...u16(name.length), 0, 0];
    body.push(new Uint8Array([80, 75, 3, 4, ...info]), name, data);
    dir.push(new Uint8Array([80, 75, 1, 2, 20, 0, ...info, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(at)]), name);
    at += 30 + name.length + data.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), k = Object.keys(files).length;
  return new Blob([...body, ...dir, new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0, ...u16(k), ...u16(k), ...u32(size), ...u32(at), 0, 0])], {type});
}
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', OX = 'http://schemas.openxmlformats.org/', MAIN = 'application/vnd.openxmlformats-officedocument.';
const types = parts => `${XML}<Types xmlns="${OX}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="${p}" ContentType="${MAIN}${t}+xml"/>`).join('')}</Types>`;
const rels = list => `${XML}<Relationships xmlns="${OX}package/2006/relationships">${list.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${OX}officeDocument/2006/relationships/${t}" Target="${target}"/>`).join('')}</Relationships>`;

// Черновик ИИ состоит из частей «Описание:» и «Заключение:», в бланке для них разные места.
function splitText() {
  const k = state.conclusion.match(/^\s*Описание:\s*([\s\S]*?)\n\s*Заключение:\s*([\s\S]*)$/);
  return k ? {description: k[1].trim(), conclusion: k[2].trim()} : {description: state.description.trim(), conclusion: state.conclusion.trim()};
}
// Word на бланке центра: метки {{код}} в шаблоне заменяются значениями.
function docx() {
  const doc = BLANK['word/document.xml'], v = id => String(state.meta[id] ?? '').trim();
  const extra = filledGroups().flatMap(g => g.items).filter(x => !doc.includes(`{{${x.id}}}`)).map(itemText);
  const own = {...splitText(), date: v('date').split('-').reverse().join('.'), height: v('height'), weight: v('weight'), rhythm: v('rhythm'), hr: v('hr'),
    bp: v('sbp') || v('dbp') ? `${v('sbp') || '—'}/${v('dbp') || '—'}` : '', bsa: bsa() ? fmt(bsa(), 2) : '', bmi: bmi() ? fmt(bmi(), 1) : '',
    extra: extra.length ? '\nДополнительно: ' + extra.join('; ') + '.' : '', foot: `${v('study') || 'Без номера'}. ${FOOT()}`, laef: shown('laef').text && shown('laef').text.replace('%', '') + '%'};
  const xml = doc.replace(/\{\{(\w+)\}\}/g, (_, id) => esc(own[id] ?? shown(id).text).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">'));
  return zip({...BLANK, 'word/document.xml': xml}, MAIN + 'wordprocessingml.document');
}
const colName = i => (i > 25 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
function xlsx() {
  const rows = [['Эхокардиография'], ...metaLine(), [], ['Показатель', 'Значение', 'Единица'], ...filledGroups().flatMap(g => [[g.title], ...g.items.map(x => [x.label, toNum(x.text) ?? x.text, x.unit])]), [], ['Описание'], [state.description], [], ['Заключение'], [state.conclusion], [], [FOOT()]];
  return book(rows, '<cols><col min="1" max="1" width="44" customWidth="1"/><col min="2" max="3" width="17" customWidth="1"/></cols>');
}
// Общая таблица: первая строка и первый столбец закреплены, включён фильтр.
function studiesXlsx(list) {
  const {head, rows} = studyTable(list, true), last = colName(head.length - 1);
  return book([head, ...rows], `<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${head.length}" width="18" customWidth="1"/></cols>`, `<autoFilter ref="A1:${last}${rows.length + 1}"/>`);
}
function book(rows, before = '', after = '') {
  const sheet = `${XML}<worksheet xmlns="${OX}spreadsheetml/2006/main">${before}<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => { const ref = colName(j) + (i + 1); return v === '' || v == null ? '' : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData>${after}</worksheet>`;
  return zip({'[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet']]), '_rels/.rels': rels([['officeDocument', 'xl/workbook.xml']]), 'xl/workbook.xml': `${XML}<workbook xmlns="${OX}spreadsheetml/2006/main" xmlns:r="${OX}officeDocument/2006/relationships"><sheets><sheet name="ЭхоКГ" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': rels([['worksheet', 'worksheets/sheet1.xml']]), 'xl/worksheets/sheet1.xml': sheet}, MAIN + 'spreadsheetml.sheet');
}
