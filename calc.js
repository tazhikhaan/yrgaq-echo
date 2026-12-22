// Расчёты протокола. Введённое врачом число всегда важнее расчёта.
const FIELD = Object.fromEntries(GROUPS.flatMap(g => g.rows.map(([id, label, unit]) => [id, {id, label, unit, group: g.title}])));
const META = [['date','Дата','','date'],['study','№ исследования','DEMO-001'],['sex','Пол','','select'],['height','Рост, см',''],['weight','Вес, кг',''],['rhythm','Ритм','синусовый'],['hr','ЧСС, уд/мин',''],['sbp','САД, мм рт. ст.',''],['dbp','ДАД, мм рт. ст.','']];

function toNum(v) {
  const s = String(v ?? '').replace(/\s/g, '').replace(',', '.').replace('−', '-');
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
}
const fmt = (n, d = 1) => Number(n.toFixed(d)).toLocaleString('ru-RU', {maximumFractionDigits: d, useGrouping: false});

let state = null; // {id, values, meta, description, conclusion, aiDraft, checks, reviewed}
const m = id => toNum(state.meta[id]);
const manual = id => String(state.values[id] ?? '').trim();
// Число показателя: введённое или, если поле пустое, расчётное.
function n(id) { return manual(id) !== '' ? toNum(manual(id)) : CALC[id] ? calc(id) : null; }
function calc(id) { const v = CALC[id][0](); return v != null && Number.isFinite(v) ? v : null; }
// Считает, только если все исходные числа есть и больше нуля.
const need = (f, ...a) => a.every(x => x != null && x > 0) ? f(...a) : null;
const bsa = () => need((h, w) => Math.sqrt(h * w / 3600), m('height'), m('weight'));
const bmi = () => need((h, w) => w / (h / 100) ** 2, m('height'), m('weight'));
const perBsa = id => () => need((v, b) => v / b, n(id), bsa());
const ratio = (a, b) => () => need((x, y) => x / y, n(a), n(b));
const pg = id => () => need(v => 4 * v * v, n(id));
const less = (big, small, f) => () => need((a, b) => a > b ? f(a, b) : null, n(big), n(small));

// код: [функция, знаков после запятой, формула для страницы «О сайте»]
const CALC = {
  lv_ef: [less('lv_edv', 'lv_esv', (a, b) => 100 * (a - b) / a), 0, '(КДО − КСО) / КДО × 100'],
  lv_sv: [less('lv_edv', 'lv_esv', (a, b) => a - b), 0, 'КДО − КСО'],
  lv_mass: [() => need((s, d, p) => 0.8 * 1.04 * ((s + d + p) ** 3 - d ** 3) + 0.6, n('ivs_d'), n('lv_edd'), n('lvpw_d')), 0, '0,8 × 1,04 × ((МЖП + КДР + ЗС)³ − КДР³) + 0,6'],
  lv_massi: [perBsa('lv_mass'), 0, 'Масса / ППТ'],
  lv_rwt: [() => need((p, d) => 2 * p / d, n('lvpw_d'), n('lv_edd')), 2, '2 × ЗС / КДР'],
  lv_edd_i: [perBsa('lv_edd'), 1], lv_esd_i: [perBsa('lv_esd'), 1],
  lv_edvi: [perBsa('lv_edv'), 0], lv_esvi: [perBsa('lv_esv'), 0],
  la_vi: [perBsa('la_volume'), 0], ra_vi: [perBsa('ra_volume'), 0],
  laef: [less('la_volume', 'la_min', (a, b) => 100 * (a - b) / a), 0, '(Макс. объём ЛП − мин.) / макс. × 100'],
  aorta_asc_index: [perBsa('aorta_asc'), 1], aorta_sinus_index: [perBsa('aorta_sinus'), 1], aorta_stj_index: [perBsa('aorta_stj'), 1],
  sv_lvot: [() => need((d, v) => Math.PI * d * d / 4 * v, n('lvot_d'), n('lvot_vti')), 0, 'π × (d ВТЛЖ)² / 4 × VTI ВТЛЖ'],
  svi_lvot: [perBsa('sv_lvot'), 0],
  co: [() => need((s, h) => s * h / 1000, n('sv_lvot'), m('hr')), 1, 'SV по ВТЛЖ × ЧСС / 1000'],
  ci: [perBsa('co'), 1],
  lvot_pg: [pg('lvot_vmax'), 0], av_pg: [pg('av_vmax'), 0], pv_pg: [pg('pv_vmax'), 0], tr_pg: [pg('tr_v'), 0, '4 × V² (также для ВТЛЖ, АК и ЛК)'],
  mv_ea: [ratio('mv_e', 'mv_a'), 1, 'E / A'], tv_ea: [ratio('tv_e', 'tv_a'), 1],
  lv_e_mean: [() => need((a, b) => (a + b) / 2, n('lv_e_lat'), n('lv_e_med')), 1, '(e′ lat + e′ med) / 2'],
  ee_ratio: [() => need((e, x) => 100 * e / x, n('mv_e'), n('lv_e_mean')), 1, 'E (м/с) × 100 / e′ среднее (см/с)'],
  rv_fac: [less('rv_eda', 'rv_esa', (a, b) => 100 * (a - b) / a), 0, '(КДП ПЖ − КСП ПЖ) / КДП ПЖ × 100'],
  tapse_spap: [() => need((t, p) => 10 * t / p, n('rv_tapse'), n('spap')), 2, 'TAPSE (мм) / РСДЛА'],
  lv_gls: [() => { const a = ['lv_gls_a4c', 'lv_gls_a2c', 'lv_gls_a3c'].map(n); return a.includes(null) ? null : (a[0] + a[1] + a[2]) / 3; }, 1, 'Среднее A4C, A2C и A3C'],
  esp: [() => need(s => 0.9 * s, m('sbp')), 0, '0,9 × САД'],
  ea: [() => need((p, s) => p / s, n('esp'), n('sv_lvot') ?? n('lv_sv')), 2, 'ESP / ударный объём'],
  eaees: [ratio('ea', 'ees'), 2],
};
// Значение для показа: {text, auto}
function shown(id) {
  if (manual(id) !== '') return {text: manual(id), auto: false};
  const v = CALC[id] ? calc(id) : null;
  return {text: v == null ? '' : fmt(v, CALC[id][1]), auto: v != null};
}

// Границы правдоподобия, а не нормы: ловят опечатки и перепутанные единицы (мм вместо см).
const LIMITS = {rv_lax:[1,9],lv_edd:[2,10],lv_esd:[1,9],ivs_d:[.3,3.5],ivs_s:[.3,4],lvpw_d:[.3,3.5],lvpw_s:[.3,4],lv_edv:[20,600],lv_esv:[5,550],rv_tapse:[.3,4.5],lv_mapse:[.2,3],rv_basal:[1.5,9],rv_mid:[1,9],aorta_asc:[1,9],aorta_sinus:[1,9],aorta_stj:[1,9],aorta_arch:[1,9],lvot_d:[1,3.5],lvot_vti:[3,60],lvot_vmax:[.2,7],av_vmax:[.3,7],mv_e:[.1,4],mv_a:[.1,4],tr_v:[.5,7],la_volume:[5,500],ra_volume:[5,500],spap:[5,180],lv_e_lat:[1,35],lv_e_med:[1,35],ivc_d:[.3,4.5],la_d:[1.5,10],pa_trunk:[1,7],lv_ef:[5,90]};
const META_LIMITS = {height:[50,230], weight:[3,300], hr:[20,250], sbp:[50,280], dbp:[20,180]};
const GRADES = new Set(['mr_grade', 'ar_grade', 'tr_grade', 'la_fill_pressure', 'pericard_effusion', 'pleural_effusion']);
function problems() {
  const out = [];
  const range = (id, label, raw, v, lim) => {
    if (String(raw ?? '').trim() === '') return;
    if (v == null) out.push({id, text: `${label}: «${raw}» не число.`});
    else if (lim && (v < lim[0] || v > lim[1])) out.push({id, text: `${label}: ${raw} выглядит неправдоподобно. Проверьте число и единицы.`});
  };
  for (const [id, label] of META) if (META_LIMITS[id]) range('m-' + id, label, state.meta[id], m(id), META_LIMITS[id]);
  for (const id in FIELD) if (!GRADES.has(id)) range(id, `${FIELD[id].label}${FIELD[id].unit ? ', ' + FIELD[id].unit : ''}`, manual(id), toNum(manual(id)), LIMITS[id]);
  const pair = (a, b, text) => { const x = n(a), y = n(b); if (x != null && y != null && y >= x) out.push({id: b, text}); };
  pair('lv_edv', 'lv_esv', 'КСО ЛЖ должен быть меньше КДО ЛЖ.');
  pair('lv_edd', 'lv_esd', 'КСР ЛЖ должен быть меньше КДР ЛЖ.');
  pair('la_volume', 'la_min', 'Минимальный объём ЛП должен быть меньше максимального.');
  pair('rv_eda', 'rv_esa', 'КСП ПЖ должна быть меньше КДП ПЖ.');
  const ef = manual('lv_ef') !== '' ? toNum(manual('lv_ef')) : null, c = calc('lv_ef');
  if (ef != null && c != null && Math.abs(ef - c) > 5) out.push({id: 'lv_ef', text: `Введённая ФВ ${manual('lv_ef')}% расходится с расчётом по объёмам (${fmt(c, 0)}%).`});
  return out;
}
// Нормы из бланков центра в единицах сайта: [код, от, до] или [код, [от, до] для мужчин, [от, до] для женщин]. null: границы нет.
// Действуют, только когда врач подтвердил их в разделе «Обучение».
const NORMS = [
  ['aorta_sinus_index', [null, 2], [null, 1.9]], ['aorta_stj_index', null, 1.7], ['aorta_asc_index', [null, 1.9], [null, 1.7]],
  ['lvot_vti', 18, null], ['lv_edd', 4.2, 5.9], ['lv_esd', 2.1, 4], ['lv_edvi', [null, 75], [null, 62]], ['lv_esvi', [null, 32], [null, 25]],
  ['svi_lvot', 35, null], ['lv_ef', [52, null], [54, null]], ['ivs_d', [null, 1], [null, 0.9]], ['lvpw_d', [null, 1], [null, 0.9]], ['lv_massi', [null, 102], [null, 88]],
  ['la_d', 3, 4], ['la_vi', null, 34], ['lavi_lv', null, 0.5], ['ra_vi', [null, 30], [null, 28]],
  ['rv_basal', null, 4.2], ['rv_mid', null, 3.6], ['rvot_dist', null, 2.8], ['rvot_prox', null, 3.6], ['rv_tapse', 1.7, null], ['rv_sprime', 14, null],
  ['mv_ea', 0.8, 2], ['mv_dt', 160, 220], ['mv_e', null, 1.2], ['lv_e_med', 7, null], ['lv_e_lat', 10, null], ['ee_ratio', null, 8], ['lv_s_med', 10, null], ['lv_s_lat', 12, null],
  ['ees', 1.5, 3], ['ea', 1.2, 2.2], ['eaees', 0.6, 0.8],
].map(([id, a, b]) => Array.isArray(a) ? {id, m: a, f: b} : {id, m: [a, b], f: [a, b], same: true});
let normIds = [];
const span = ([a, b]) => { const s = x => String(x).replace('.', ','); return a == null ? '< ' + s(b) : b == null ? '> ' + s(a) : s(a) + '–' + s(b); };
const normText = (q, sex) => q.same ? span(q.m) : sex === 'мужской' ? span(q.m) : sex === 'женский' ? span(q.f) : `м ${span(q.m)}, ж ${span(q.f)}`;
// Оценка по подтверждённой норме: '' если нормы нет, не подтверждена или для неё нужен пол.
function verdict(id) {
  const q = NORMS.find(x => x.id === id), v = toNum(shown(id).text), sex = state.meta.sex; // сравниваем то число, которое видит врач
  if (!q || !normIds.includes(id) || v == null || !(q.same || sex)) return '';
  const [a, b] = sex === 'женский' ? q.f : q.m;
  if (a != null && b != null) return v < a ? 'ниже нормы' : v > b ? 'выше нормы' : 'в норме';
  if (v === (a ?? b)) return 'на границе нормы'; // в бланке строгие «<» и «>»
  return a != null ? (v > a ? 'в норме' : 'ниже нормы') : v < b ? 'в норме' : 'выше нормы';
}
const normLines = () => NORMS.filter(q => normIds.includes(q.id) && shown(q.id).text).map(q => `- ${FIELD[q.id].label}: ${shown(q.id).text}, норма ${normText(q, state.meta.sex)}, ${verdict(q.id) || 'оценки нет: не указан пол'}`);

// Все заполненные показатели по разделам: [{title, items: [{label, unit, text, auto}]}]
const filledGroups = () => GROUPS.map(g => ({title: g.title, items: g.rows.map(([id, label, unit]) => ({id, label, unit, ...shown(id)})).filter(x => x.text !== '')})).filter(g => g.items.length);
const metaLine = () => [
  ...META.filter(([id]) => String(state.meta[id] ?? '').trim()).map(([id, label]) => [label.split(',')[0], state.meta[id] + (label.includes(',') ? ' ' + label.split(', ').slice(1).join(', ') : '')]),
  ...(bsa() ? [['ППТ', fmt(bsa(), 2) + ' м²'], ['ИМТ', fmt(bmi(), 1) + ' кг/м²']] : [])];
// Таблица сохранённых исследований: строка на исследование. all: все показатели, иначе только те, что где-то заполнены.
function studyTable(list, all) {
  const was = state, ids = Object.keys(FIELD), seen = {};
  for (const id of ids) seen[FIELD[id].label] = (seen[FIELD[id].label] || 0) + 1;
  let data;
  try {
    data = list.map(s => {
      state = {...s, meta: s.meta || {}, values: s.values || {}};
      const num = v => toNum(v) ?? v ?? '', b = bsa();
      return {meta: ['study', 'date', 'sex', 'height', 'weight', 'rhythm', 'hr', 'sbp', 'dbp'].map(k => ['study', 'date', 'sex', 'rhythm'].includes(k) ? state.meta[k] || '' : num(state.meta[k])),
        size: b ? [toNum(fmt(b, 2)), toNum(fmt(bmi(), 1))] : ['', ''], values: Object.fromEntries(ids.map(id => [id, num(shown(id).text)])),
        end: [s.description || '', s.conclusion || '', s.reviewed ? 'проверено врачом' : 'черновик']};
    });
  } finally { state = was; }
  const use = ids.filter(id => all || data.some(d => d.values[id] !== ''));
  const name = id => { const f = FIELD[id]; return (seen[f.label] > 1 ? f.group + ': ' : '') + f.label + (f.unit ? ', ' + f.unit : ''); };
  return {head: ['№ исследования', 'Дата', 'Пол', 'Рост, см', 'Вес, кг', 'Ритм', 'ЧСС, уд/мин', 'САД, мм рт. ст.', 'ДАД, мм рт. ст.', 'ППТ, м²', 'ИМТ, кг/м²', ...use.map(name), 'Описание', 'Заключение', 'Статус'],
    rows: data.map(d => [...d.meta, ...d.size, ...use.map(id => d.values[id]), ...d.end])};
}
const itemText = x => `${x.label} ${x.text}${x.unit ? (x.unit === '%' ? '%' : ' ' + x.unit) : ''}`;

function ruleText() {
  const parts = filledGroups().map(g => `${g.title}: ${g.items.map(itemText).join('; ').replace(/\.$/, '')}.`);
  if (state.description.trim()) parts.push('Описание врача: ' + state.description.trim());
  return parts.length ? parts.join('\n\n') : '';
}

// Числа в тексте ИИ, которых нет во введённых данных (с учётом округления).
function strangeNumbers(text, source) {
  const grab = s => (s.replace(/[−–]/g, '-').match(/\d+(?:[.,]\d+)?/g) || []);
  const known = grab(source).map(toNum);
  const body = text.replace(/^\s*\d+[.)]\s/gm, '');
  return [...new Set(grab(body))].filter(t => {
    const v = toNum(t), d = (t.split(/[.,]/)[1] || '').length;
    return !known.some(k => Math.abs(k - v) < 1e-9 || (Math.abs(k - v) <= 0.5 * 10 ** -d + 1e-9));
  });
}
