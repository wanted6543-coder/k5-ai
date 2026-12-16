// Real weather for drivers. The reply is built here from the forecast numbers, no model rewrites it.
// Works the same for every provider because server.js sends it as a prepared answer.

const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const TIMEOUT_MS = 6000;

export const ASK_CITY = 'В каком городе посмотреть погоду?';
export const FAIL_REPLY = 'Не получилось загрузить прогноз прямо сейчас. Попробуй ещё раз чуть позже.';

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

// ---- is it a weather question ---------------------------------------------------------
const HARD_FAULT = /(?:абс|abs|ebs|эбс|ошибк|предохран|ламп|горит|adblue|адблю|ретардер|двигател|тормоз|аккумулятор|давлен)/;
const WEATHER_WORD = /(?:погод|прогноз|метео)/;
const PRECIP = /(?:дожд|ливн|снег|снегопад|метел|вьюг|мороз|морозн|гололед|гололедиц|оттепел|похолодан|потеплен|ветер|ветрен|туман|град\b|гроз|жарко|холодно|тепло\s+ли|температур\S*\s+(?:на\s+улиц|за\s+окн|воздух))/;
const WHEN = /(?:будет|завтра|послезавтра|сегодня|сейчас|на\s+недел|на\s+выходн|ночью|вечером|утром|днем|ближайш|на\s+\d\s+дн|в\s+(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье))/;
const TRUCK_ADVICE = /(?:шин|колес|резин|цеп[иь]|противоскольз|заводит|запуск|масл|топлив|солярк|парафин|стекл|омыват|гидравл|воздушн|к5|камаз|кабин)/;

export function isWeatherQuestion(text = '') {
  const t = norm(text);
  if (!t || t.length > 300) return false;
  if (HARD_FAULT.test(t)) return false;
  if (WEATHER_WORD.test(t)) return true;
  if (PRECIP.test(t) && WHEN.test(t) && !TRUCK_ADVICE.test(t)) return true;
  return false;
}

// ---- cities ----------------------------------------------------------------------------
// Nominative names of the biggest Russian cities (and a few neighbours). Case endings are matched by stem.
const CITIES = ('Москва|Санкт-Петербург|Новосибирск|Екатеринбург|Казань|Нижний Новгород|Челябинск|Самара|Омск|Ростов-на-Дону|Уфа|Красноярск|Воронеж|Пермь|Волгоград|Краснодар|Саратов|Тюмень|Тольятти|Ижевск|Барнаул|Ульяновск|Иркутск|Хабаровск|Ярославль|Владивосток|Махачкала|Томск|Оренбург|Кемерово|Новокузнецк|Рязань|Астрахань|Набережные Челны|Пенза|Липецк|Киров|Чебоксары|Тула|Калининград|Курск|Севастополь|Симферополь|Улан-Удэ|Ставрополь|Сочи|Тверь|Магнитогорск|Иваново|Брянск|Белгород|Сургут|Владимир|Архангельск|Нижний Тагил|Чита|Калуга|Смоленск|Волжский|Курган|Орёл|Череповец|Вологда|Владикавказ|Саранск|Мурманск|Якутск|Грозный|Тамбов|Стерлитамак|Кострома|Петрозаводск|Нижневартовск|Йошкар-Ола|Новороссийск|Таганрог|Комсомольск-на-Амуре|Сыктывкар|Нальчик|Дзержинск|Орск|Братск|Благовещенск|Энгельс|Ангарск|Королёв|Мытищи|Старый Оскол|Великий Новгород|Балашиха|Подольск|Хасавюрт|Бийск|Псков|Прокопьевск|Рыбинск|Балаково|Армавир|Люберцы|Северодвинск|Абакан|Норильск|Сызрань|Петропавловск-Камчатский|Волгодонск|Златоуст|Уссурийск|Каменск-Уральский|Мичуринск|Миасс|Назрань|Елец|Новочеркасск|Салават|Березники|Ухта|Альметьевск|Нефтекамск|Нижнекамск|Елабуга|Набережные Челны|Тобольск|Ноябрьск|Новый Уренгой|Магадан|Южно-Сахалинск|Анапа|Геленджик|Минск|Гомель|Брест|Витебск|Могилев|Гродно|Алматы|Астана|Киев|Харьков|Одесса|Ташкент|Тбилиси|Ереван|Бишкек|Варшава|Берлин').split('|');
const ALIASES = { 'питер': 'Санкт-Петербург', 'спб': 'Санкт-Петербург', 'петербург': 'Санкт-Петербург', 'мск': 'Москва', 'екб': 'Екатеринбург', 'екат': 'Екатеринбург', 'нск': 'Новосибирск', 'новосиб': 'Новосибирск', 'нн': 'Нижний Новгород', 'владик': 'Владивосток' };
const END = '(?:а|я|ы|и|е|у|ю|о|ь|ый|ой|ей|ою|ею|ом|ем|ью|ах|ях|ами|ями|ов|ев|ий|его|ему|им|ого|ому|ая|ое|ые|ых|ыми|ую)?';
function stemOf(seg) { const m = seg.replace(/(?:ие|ые|ий|ый|ой|ая|яя|ое|ее|ь|й|а|я|ы|и|е|о|у)$/, ''); return m.length >= 2 ? m : seg; }
function segRegex(seg) { return new RegExp('^' + stemOf(seg).replace(/[-]/g, '\\-') + END + '$'); }
const CITY_INDEX = CITIES.map((name) => {
  const tokens = norm(name).split(' ').map((tok) => tok.split('-').map(segRegex));
  return { name, tokens };
}).sort((a, b) => b.tokens.length - a.tokens.length || b.name.length - a.name.length);
const ORYOL = /^орл(?:е|а|у|ом|ы)?$/; // «в Орле»: the ё drops out
const KOROLEV = /^королев(?:е|а|у|ом)?$/;

function tokenMatches(tokRegs, word) {
  const segs = word.split('-');
  if (segs.length !== tokRegs.length) return false;
  return segs.every((s, i) => tokRegs[i].test(s));
}

// all words of the text with their positions (letters and hyphens only)
function wordsOf(text) {
  return [...norm(text).matchAll(/[a-zа-я0-9]+(?:-[a-zа-я0-9]+)*/g)].map((m) => ({ w: m[0], i: m.index }));
}

function dictionaryCities(words) {
  const found = [];
  const used = new Set();
  for (let i = 0; i < words.length; i++) {
    if (used.has(i)) continue;
    let hit = null;
    for (const c of CITY_INDEX) {
      const n = c.tokens.length;
      if (i + n > words.length) continue;
      let ok = true;
      for (let k = 0; k < n; k++) if (!tokenMatches(c.tokens[k], words[i + k].w)) { ok = false; break; }
      if (ok) { hit = { name: c.name, n }; break; }
    }
    if (!hit) {
      const w = words[i].w;
      if (ORYOL.test(w)) hit = { name: 'Орёл', n: 1 };
      else if (KOROLEV.test(w)) hit = { name: 'Королёв', n: 1 };
      else if (ALIASES[w]) hit = { name: ALIASES[w], n: 1 };
      else if (/^питер\S{0,3}$/.test(w)) hit = { name: 'Санкт-Петербург', n: 1 };
      else if (/^нижн(?:ий|ем|ему|его)$/.test(w)) hit = { name: 'Нижний Новгород', n: 1 };
      else if (/^ростов(?:е|у|а)?$/.test(w)) hit = { name: 'Ростов-на-Дону', n: 1 };
    }
    if (hit) {
      // the short word «ростов» or «нижний» must not swallow the longer full name
      found.push({ name: hit.name, pos: i });
      for (let k = 0; k < hit.n; k++) used.add(i + k);
    }
  }
  return found;
}

const NOT_CITY = new Set(('сегодня завтра послезавтра сейчас вчера утром днем вечером ночью неделе неделю недели выходные выходных выходной понедельник вторник среду четверг пятницу субботу воскресенье ближайшие ближайшие дни дня дней день ночь бак баке баку бака стоянке стоянку парковке заправке мосту тоннеле перевале горах степи поле лесу деревне селе вечера утра обеда обед ночи полдень вечеру утру утро вечер дороге дорогу дорога пути путь трассе трасса трассу рейсе рейс рейсу пути машине кабине мире стране россии области регионе районе городе городу город этом этот эту эти этой такая такой какая какой какое какую какие нашем нашей нашу вашем вашей моем моей общем целом принципе зависимости том той тот это там тут здесь будет будут была было погода погоду погоды погоде прогноз прогнозе прогноза ближайшее ближайший ближайшую порядке итоге виде течение час часа часов минут минуты секунду начале конце середине середину первой второй третьей четверг четверга пятницу').split(' '));

// word -> possible nominative forms for towns that are not in the list above
function nominatives(word) {
  const out = new Set([word]);
  const w = word;
  const rep = (suf, ...to) => { if (w.endsWith(suf) && w.length - suf.length >= 3) to.forEach((x) => out.add(w.slice(0, w.length - suf.length) + x)); };
  rep('е', 'а', 'я', '', 'ь', 'о', 'е');
  rep('и', 'ь', 'а', 'я', 'ия', 'и');
  rep('ы', 'а');
  rep('у', 'а', '', 'о');
  rep('ю', 'я', 'ь');
  rep('ом', '', 'о');
  rep('ах', 'ы'); rep('ях', 'и'); rep('ах', 'а');
  rep('ем', 'ь', 'й');
  return [...out];
}
function formsOf(phrase) {
  const segs = phrase.split('-');
  const first = nominatives(segs[0]);
  const last = segs.length > 1 ? nominatives(segs[segs.length - 1]) : [];
  const res = new Set();
  if (segs.length === 1) first.forEach((f) => res.add(f));
  else {
    first.forEach((f) => res.add([f, ...segs.slice(1)].join('-')));
    last.forEach((l) => res.add([...segs.slice(0, -1), l].join('-')));
  }
  return [...res].slice(0, 8);
}

const geoCache = new Map();
async function fetchJson(url, ms = TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

// Returns {place} or null (not found). Throws when the service is unreachable.
async function geocode(name, exact = true) {
  const key = norm(name) + '|' + exact;
  if (geoCache.has(key)) return geoCache.get(key);
  const j = await fetchJson(GEO + '?name=' + encodeURIComponent(name) + '&language=ru&count=10&format=json');
  const want = norm(name);
  let list = (j.results || []).filter((r) => String(r.feature_code || '').startsWith('PPL'));
  if (exact) list = list.filter((r) => norm(r.name) === want);
  list.sort((a, b) => (b.population || 0) - (a.population || 0) || ((b.country_code === 'RU') - (a.country_code === 'RU')));
  const best = list[0] || null;
  const place = best && { name: best.name, lat: best.latitude, lon: best.longitude, country: best.country, cc: best.country_code, admin1: best.admin1, pop: best.population || 0 };
  geoCache.set(key, place);
  if (geoCache.size > 500) geoCache.delete(geoCache.keys().next().value);
  return place;
}

const PREP = new Set(['в', 'во', 'по', 'для', 'до', 'из', 'от', 'под', 'около', 'возле', 'у', 'на', 'близ', 'через', 'к']);

// Finds the cities named in the text. Returns {cities:[place], failed:boolean}.
export async function findCities(text, { bare = false } = {}) {
  const words = wordsOf(text);
  const dict = dictionaryCities(words);
  const places = [];
  let failed = false;
  const triedCap = [];
  const seen = new Set();
  const push = (p) => { if (p && !seen.has(p.lat + ',' + p.lon)) { seen.add(p.lat + ',' + p.lon); places.push(p); } };
  const covered = new Set();
  for (const d of dict) {
    try {
      const p = await geocode(d.name);
      if (p) { push({ ...p, big: true }); covered.add(d.pos); }
    } catch { failed = true; }
  }
  if (places.length) return { cities: places.slice(0, 2), failed };
  // not in the list: try the word after a preposition (or the whole short reply)
  const cands = [];
  for (let i = 0; i < words.length; i++) {
    const prevOk = bare ? i === 0 : (PREP.has(words[i - 1]?.w) || /(?:погод\S*|прогноз\S*)$/.test(words[i - 1]?.w || ''));
    if (!prevOk) continue;
    const w = words[i].w;
    if (NOT_CITY.has(w) || PREP.has(w) || w.length < 3 || /^\d/.test(w)) continue;
    cands.push({ w, cap: /[А-ЯЁA-Z]/.test(String(text).charAt(words[i].i)) });
    if (cands.length >= 2) break;
  }
  for (const { w, cap } of cands) {
    const forms = formsOf(w);
    let got = null;
    try {
      const res = await Promise.all(forms.map((f) => geocode(f[0].toUpperCase() + f.slice(1)).catch(() => 'err')));
      if (res.every((x) => x === 'err')) failed = true;
      got = res.filter((x) => x && x !== 'err').sort((a, b) => b.pop - a.pop)[0] || null;
      if (got && !cap && got.pop < 50000) got = null; // lower case and small: probably not a city
      if (!got && cap) triedCap.push(w);
    } catch { failed = true; }
    if (got) push(got);
  }
  return { cities: places.slice(0, 2), failed, triedCap };
}

// ---- which days -------------------------------------------------------------------------
const WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WD_ACC = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
export function askedDays(text = '') {
  const t = norm(text);
  const wd = [/воскресен/, /понедельник/, /вторник/, /сред[уы]/, /четверг/, /пятниц/, /суббот/].findIndex((r) => r.test(t));
  if (/послезавтра/.test(t)) return { mode: 'offsets', offsets: [2] };
  if (/завтра/.test(t)) return { mode: 'offsets', offsets: [1] , alsoToday: /сегодня/.test(t) };
  if (/на\s+выходн/.test(t)) return { mode: 'weekend' };
  if (/на\s+недел|ближайш\S*\s+дн|на\s+(?:[5-7]|пять|шесть|семь)\s+дн/.test(t)) return { mode: 'range', count: 5 };
  if (/на\s+(?:3|три)\s+дня/.test(t)) return { mode: 'range', count: 3 };
  if (wd >= 0 && /(?:в|на)\s+(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресен)/.test(t)) return { mode: 'weekday', wd };
  if (/сейчас|сегодня|на\s+улице|за\s+окном/.test(t)) return { mode: 'today' };
  return { mode: 'default' };
}

// ---- forecast ---------------------------------------------------------------------------
const CODE = { 0: 'ясно', 1: 'малооблачно', 2: 'переменная облачность', 3: 'пасмурно', 45: 'туман', 48: 'туман с изморозью', 51: 'слабая морось', 53: 'морось', 55: 'сильная морось', 56: 'ледяная морось', 57: 'сильная ледяная морось', 61: 'небольшой дождь', 63: 'дождь', 65: 'сильный дождь', 66: 'ледяной дождь', 67: 'сильный ледяной дождь', 71: 'небольшой снег', 73: 'снег', 75: 'сильный снег', 77: 'снежная крупа', 80: 'небольшие ливни', 81: 'ливни', 82: 'сильные ливни', 85: 'снегопад', 86: 'сильный снегопад', 95: 'гроза', 96: 'гроза с градом', 99: 'сильная гроза с градом' };
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const num = (x) => (x === null || x === undefined || Number.isNaN(+x)) ? null : +x;
const deg = (x) => { const n = Math.round(x); return (n < 0 ? '−' : '') + Math.abs(n); };
const tempRange = (lo, hi) => { const a = Math.round(lo), b = Math.round(hi); return a === b ? deg(a) + ' °C' : deg(a) + '…' + deg(b) + ' °C'; };
const mm = (x) => { const n = Math.round(x * 10) / 10; return String(n).replace('.', ','); };

async function loadForecast(p) {
  const url = FORECAST + '?latitude=' + p.lat + '&longitude=' + p.lon +
    '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max' +
    '&timezone=auto&forecast_days=7&wind_speed_unit=ms';
  const j = await fetchJson(url);
  if (!j || !j.daily || !Array.isArray(j.daily.time) || !j.daily.time.length) throw new Error('bad forecast');
  return j;
}

function dayLine(d, i, label) {
  const [y, m, dd] = d.daily.time[i].split('-').map(Number);
  const lo = num(d.daily.temperature_2m_min[i]), hi = num(d.daily.temperature_2m_max[i]);
  const code = d.daily.weather_code[i];
  const pr = num(d.daily.precipitation_sum[i]) || 0;
  const snow = num(d.daily.snowfall_sum?.[i]) || 0;
  const prob = num(d.daily.precipitation_probability_max?.[i]);
  const wind = num(d.daily.wind_speed_10m_max[i]);
  const gust = num(d.daily.wind_gusts_10m_max[i]);
  if (lo === null || hi === null) return null;
  const parts = [tempRange(lo, hi), CODE[code] || 'облачно'];
  if (pr >= 0.1) {
    let s = 'осадки ' + mm(pr) + ' мм';
    if (snow >= 0.5) s += ', снега ~' + mm(snow) + ' см';
    if (prob !== null && prob > 0) s += ', вероятность ' + Math.round(prob) + '%';
    parts.push(s);
  } else parts.push('без осадков');
  if (wind !== null) parts.push('ветер до ' + Math.round(wind) + ' м/с' + (gust !== null && gust >= 12 ? ', порывы до ' + Math.round(gust) : ''));
  return { text: label + ' (' + dd + ' ' + MONTHS[m - 1] + '): ' + parts.join(', ') + '.', lo, hi, code, pr, gust, snow };
}

function driverHint(rows) {
  const has = (f) => rows.some(f);
  if (has((r) => [56, 57, 66, 67].includes(r.code))) return 'Ожидается ледяной дождь или морось: гололёд, дистанцию побольше и скорость пониже.';
  if (has((r) => [71, 73, 75, 77, 85, 86].includes(r.code) || (r.snow >= 1))) return 'Будет снег, на трассе возможна скользкая дорога и снежный накат.';
  if (has((r) => r.pr >= 1 && r.lo <= 1 && r.hi >= -3)) return 'Около нуля и с осадками возможен гололёд, особенно ночью и утром.';
  if (has((r) => r.pr >= 0.3 && r.lo <= -1 && r.hi <= 2)) return 'Мороз с осадками: возможна наледь.';
  if (has((r) => [45, 48].includes(r.code))) return 'Возможен туман, видимость будет хуже.';
  if (has((r) => [95, 96, 99].includes(r.code))) return 'Возможна гроза.';
  if (has((r) => r.gust !== null && r.gust >= 17)) return 'Сильные порывы ветра, на открытых участках держи руль крепче.';
  return '';
}

async function placeBlock(p, days, note) {
  const d = await loadForecast(p);
  const n = d.daily.time.length;
  const dow = (i) => new Date(d.daily.time[i] + 'T00:00:00Z').getUTCDay();
  let idx = []; // [index, label]
  const rel = (i) => (i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : i === 2 ? 'Послезавтра' : null);
  const named = (i) => rel(i) || (WD[dow(i)][0].toUpperCase() + WD[dow(i)].slice(1));
  if (days.mode === 'offsets') { if (days.alsoToday) idx.push([0, 'Сегодня']); days.offsets.forEach((o) => idx.push([o, rel(o)])); }
  else if (days.mode === 'weekday') { const i = [...Array(n).keys()].find((k) => dow(k) === days.wd && k > 0) ?? [...Array(n).keys()].find((k) => dow(k) === days.wd); idx.push([i, named(i)]); }
  else if (days.mode === 'weekend') { [...Array(n).keys()].filter((k) => [6, 0].includes(dow(k))).slice(0, 2).forEach((k) => idx.push([k, named(k)])); }
  else if (days.mode === 'range') { for (let k = 0; k < Math.min(days.count, n); k++) idx.push([k, named(k)]); }
  else if (days.mode === 'today') idx.push([0, 'Сегодня']);
  else { idx.push([0, 'Сегодня'], [1, 'Завтра']); }
  idx = idx.filter(([i]) => i !== undefined && i < n);
  if (!idx.length) throw new Error('no days');
  const title = p.name + (p.cc && p.cc !== 'RU' && p.country ? ' (' + p.country + ')' : (!p.big && p.admin1 && p.pop < 150000 ? ' (' + p.admin1 + ')' : ''));
  const lines = ['**' + title + ' — погода**'];
  const cur = d.current;
  if (idx[0][0] === 0 && cur && num(cur.temperature_2m) !== null) {
    let s = 'Сейчас ' + deg(cur.temperature_2m) + ' °C, ' + (CODE[cur.weather_code] || 'облачно');
    const feels = num(cur.apparent_temperature);
    if (feels !== null && Math.abs(feels - cur.temperature_2m) >= 3) s += ', ощущается как ' + deg(feels);
    lines.push(s + '.');
  }
  const rows = [];
  for (const [i, label] of idx) { const r = dayLine(d, i, label); if (r) { rows.push(r); lines.push(r.text); } }
  if (!rows.length) throw new Error('empty rows');
  const hint = driverHint(rows);
  if (hint) lines.push(hint);
  return lines.join('\n');
}

const dayFrom = (text, history) => {
  let d = askedDays(text);
  if (d.mode === 'default') {
    for (let i = history.length - 1; i >= 0 && i >= history.length - 4; i--) {
      const h = history[i];
      if (h && h.role === 'user' && typeof h.text === 'string' && isWeatherQuestion(h.text)) { d = askedDays(h.text); break; }
    }
  }
  return d;
};

// City of the latest weather answer in the dialogue («**Казань — погода**»), for follow-ups like «а послезавтра?».
function prevWeatherCity(hist, depth = 6) {
  for (let i = hist.length - 1; i >= 0 && i >= hist.length - depth; i--) {
    const h = hist[i];
    if (!h || h.role !== 'model') continue;
    const m = String(h.text).match(/\*\*([^*\n]+?) — погода\*\*/);
    if (m) return m[1].replace(/\s*\([^)]*\)\s*$/, '').trim();
  }
  return '';
}
async function placeByName(name) {
  try { const p = await geocode(name); return p ? { ...p, big: true } : null; } catch { return 'err'; }
}

// Main entry. Returns a ready reply string, or '' when the message is not a weather question.
export async function weatherReply(text = '', history = []) {
  try {
    const hist = Array.isArray(history) ? history.filter((h) => h && typeof h.text === 'string') : [];
    const last = hist[hist.length - 1];
    const msg = String(text).trim();
    if (!msg) return '';
    let mode = null; // 'direct' | 'askedCity' | 'afterWeather'
    if (isWeatherQuestion(msg)) mode = 'direct';
    else if (last && last.role === 'model' && last.text.includes(ASK_CITY) && msg.length <= 60) mode = 'askedCity';
    else if (last && last.role === 'model' && / — погода\*\*/.test(last.text) && msg.length <= 50 && /^(?:а\s+)?(?:(?:в|во|по|для|у)\s+)?\S/i.test(msg) && !HARD_FAULT.test(norm(msg))) mode = 'afterWeather';
    if (!mode) return '';
    const prevCity = prevWeatherCity(hist);
    // «а послезавтра?», «а на выходные?», «а в пятницу?»: same city as the last forecast, other days
    const timeOnly = askedDays(msg).mode !== 'default';
    if (mode === 'afterWeather' && !/^(?:а\s+)?(?:в|во|по|для|у)\s/i.test(norm(msg)) && !timeOnly) return '';
    let found;
    try { found = await findCities(msg, { bare: mode !== 'direct' }); } catch { found = { cities: [], failed: true }; }
    if (!found.cities.length && prevCity && (timeOnly || mode === 'direct')) {
      const p = await placeByName(prevCity);
      if (p === 'err') return FAIL_REPLY;
      if (p) found = { cities: [p], failed: false };
    }
    if (!found.cities.length) {
      if (mode === 'direct') {
        if (found.failed) return FAIL_REPLY;
        if (found.triedCap && found.triedCap.length) return 'Не нашёл такой город. Напиши название ещё раз, например «Казань».';
        return ASK_CITY;
      }
      if (mode === 'afterWeather' && !/^(?:а\s+)?(?:в|во|по|для|у)\s/i.test(norm(msg))) return '';
      return found.failed ? FAIL_REPLY : '';
    }
    const days = dayFrom(msg, mode === 'direct' ? hist : hist.slice(0, -1));
    const blocks = [];
    for (const c of found.cities) blocks.push(await placeBlock(c, days));
    return blocks.join('\n\n');
  } catch (e) {
    console.error('Weather failed:', e.message);
    return FAIL_REPLY;
  }
}
