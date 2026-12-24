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


// ---- fallback sources -------------------------------------------------------------------
// Open-Meteo answers the Render server with 429 (checked 22-24 Dec 2026), while MET Norway and wttr.in answer it.
// Known cities have saved coordinates, so a failed geocoding lookup does not stop the forecast.
const CITY_COORDS = {
  'москва': [55.752, 37.618, 'RU', 10381222, 'Москва', 'Россия', 'Europe/Moscow'],
  'санкт-петербург': [59.939, 30.314, 'RU', 5351935, 'Санкт-Петербург', 'Россия', 'Europe/Moscow'],
  'новосибирск': [55.023, 82.932, 'RU', 1612833, 'Новосибирская Область', 'Россия', 'Asia/Novosibirsk'],
  'екатеринбург': [56.857, 60.615, 'RU', 1495066, 'Свердловская Область', 'Россия', 'Asia/Yekaterinburg'],
  'казань': [55.789, 49.122, 'RU', 1243500, 'Татарстан', 'Россия', 'Europe/Moscow'],
  'нижний новгород': [56.329, 44.002, 'RU', 1259013, 'Нижегородская Область', 'Россия', 'Europe/Moscow'],
  'челябинск': [55.161, 61.429, 'RU', 1202371, 'Челябинская', 'Россия', 'Asia/Yekaterinburg'],
  'самара': [53.208, 50.136, 'RU', 1163399, 'Самарская Область', 'Россия', 'Europe/Samara'],
  'омск': [54.992, 73.369, 'RU', 1172070, 'Омская Область', 'Россия', 'Asia/Omsk'],
  'ростов-на-дону': [47.22, 39.708, 'RU', 1130305, 'Ростовская Область', 'Россия', 'Europe/Moscow'],
  'уфа': [54.743, 55.968, 'RU', 1120547, 'Башкортостан', 'Россия', 'Asia/Yekaterinburg'],
  'красноярск': [56.037, 92.931, 'RU', 1090811, 'Красноярский Край', 'Россия', 'Asia/Krasnoyarsk'],
  'воронеж': [51.668, 39.192, 'RU', 1047549, 'Воронежская Область', 'Россия', 'Europe/Moscow'],
  'пермь': [58.01, 56.25, 'RU', 982419, 'Пермский край', 'Россия', 'Asia/Yekaterinburg'],
  'волгоград': [48.714, 44.498, 'RU', 1013533, 'Волгоградская Область', 'Россия', 'Europe/Volgograd'],
  'краснодар': [45.045, 38.982, 'RU', 899541, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'саратов': [51.54, 45.99, 'RU', 844858, 'Саратовская область', 'Россия', 'Europe/Saratov'],
  'тюмень': [57.152, 65.527, 'RU', 768358, 'Тюмень', 'Россия', 'Asia/Yekaterinburg'],
  'тольятти': [53.53, 49.346, 'RU', 702879, 'Самарская Область', 'Россия', 'Europe/Samara'],
  'ижевск': [56.852, 53.199, 'RU', 648213, 'Удмуртия', 'Россия', 'Europe/Samara'],
  'барнаул': [53.362, 83.728, 'RU', 632372, 'Алтайский Край', 'Россия', 'Asia/Barnaul'],
  'ульяновск': [54.328, 48.387, 'RU', 626540, 'Ульяновская Область', 'Россия', 'Europe/Ulyanovsk'],
  'иркутск': [52.296, 104.291, 'RU', 623869, 'Иркутская Область', 'Россия', 'Asia/Irkutsk'],
  'хабаровск': [48.462, 135.097, 'RU', 618150, 'Хабаровский Край', 'Россия', 'Asia/Vladivostok'],
  'ярославль': [57.63, 39.874, 'RU', 608722, 'Ярославская Область', 'Россия', 'Europe/Moscow'],
  'владивосток': [43.106, 131.874, 'RU', 604901, 'Приморский Край', 'Россия', 'Asia/Vladivostok'],
  'махачкала': [42.978, 47.5, 'RU', 596356, 'Дагестан', 'Россия', 'Europe/Moscow'],
  'томск': [56.5, 84.982, 'RU', 574002, 'Томская Область', 'Россия', 'Asia/Tomsk'],
  'оренбург': [51.767, 55.099, 'RU', 564773, 'Оренбургская Область', 'Россия', 'Asia/Yekaterinburg'],
  'кемерово': [55.354, 86.104, 'RU', 558973, 'Кемеровская Область-Кузбасс', 'Россия', 'Asia/Novokuznetsk'],
  'новокузнецк': [53.758, 87.136, 'RU', 539616, 'Кемеровская Область-Кузбасс', 'Россия', 'Asia/Novokuznetsk'],
  'рязань': [54.627, 39.704, 'RU', 538962, 'Рязанская Область', 'Россия', 'Europe/Moscow'],
  'астрахань': [46.35, 48.041, 'RU', 533925, 'Астраханская Область', 'Россия', 'Europe/Astrakhan'],
  'набережные челны': [55.737, 52.42, 'RU', 509870, 'Татарстан', 'Россия', 'Europe/Moscow'],
  'пенза': [53.196, 45.011, 'RU', 523553, 'Пензенская Область', 'Россия', 'Europe/Moscow'],
  'липецк': [52.588, 39.552, 'RU', 509735, 'Липецкая Область', 'Россия', 'Europe/Moscow'],
  'киров': [58.598, 49.658, 'RU', 507155, 'Кировская Область', 'Россия', 'Europe/Kirov'],
  'чебоксары': [56.132, 47.246, 'RU', 492331, 'Чувашия', 'Россия', 'Europe/Moscow'],
  'тула': [54.196, 37.618, 'RU', 482873, 'Тульская Область', 'Россия', 'Europe/Moscow'],
  'калининград': [54.706, 20.511, 'RU', 475056, 'Калининградская Область', 'Россия', 'Europe/Kaliningrad'],
  'курск': [51.727, 36.185, 'RU', 448733, 'Курская Область', 'Россия', 'Europe/Moscow'],
  'севастополь': [44.608, 33.521, 'UA', 547820, 'Gorod Sevastopol', 'Украина', 'Europe/Simferopol'],
  'симферополь': [44.957, 34.111, 'UA', 336460, 'Крым', 'Украина', 'Europe/Simferopol'],
  'улан-удэ': [51.826, 107.6, 'RU', 360278, 'Бурятия', 'Россия', 'Asia/Irkutsk'],
  'ставрополь': [45.034, 41.964, 'RU', 433931, 'Ставрополье', 'Россия', 'Europe/Moscow'],
  'сочи': [43.597, 39.725, 'RU', 327608, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'тверь': [56.858, 35.901, 'RU', 420065, 'Тверская Область', 'Россия', 'Europe/Moscow'],
  'магнитогорск': [53.398, 59.007, 'RU', 413351, 'Челябинская', 'Россия', 'Asia/Yekaterinburg'],
  'иваново': [57.0, 40.973, 'RU', 406113, 'Ивановская Область', 'Россия', 'Europe/Moscow'],
  'брянск': [53.271, 34.321, 'RU', 427236, 'Брянская Область', 'Россия', 'Europe/Moscow'],
  'белгород': [50.603, 36.581, 'RU', 345289, 'Белгородская Область', 'Россия', 'Europe/Moscow'],
  'сургут': [61.258, 73.418, 'RU', 300367, 'Ханты-Мансийский АО', 'Россия', 'Asia/Yekaterinburg'],
  'владимир': [56.139, 40.4, 'RU', 357024, 'Владимирская область', 'Россия', 'Europe/Moscow'],
  'архангельск': [64.546, 40.552, 'RU', 349742, 'Архангельская Область', 'Россия', 'Europe/Moscow'],
  'нижний тагил': [57.919, 59.965, 'RU', 381116, 'Свердловская Область', 'Россия', 'Asia/Yekaterinburg'],
  'чита': [52.043, 113.492, 'RU', 349005, 'Забайкальский Край', 'Россия', 'Asia/Chita'],
  'калуга': [54.531, 36.27, 'RU', 340851, 'Калужская Область', 'Россия', 'Europe/Moscow'],
  'смоленск': [54.778, 32.051, 'RU', 330025, 'Смоленская Область', 'Россия', 'Europe/Moscow'],
  'волжский': [48.786, 44.78, 'RU', 323293, 'Волгоградская Область', 'Россия', 'Europe/Volgograd'],
  'курган': [55.449, 65.343, 'RU', 309285, 'Курганская Область', 'Россия', 'Asia/Yekaterinburg'],
  'орел': [52.969, 36.079, 'RU', 303696, 'Орловская область', 'Россия', 'Europe/Moscow'],
  'череповец': [59.133, 37.9, 'RU', 315738, 'Вологодская Область', 'Россия', 'Europe/Moscow'],
  'вологда': [59.224, 39.884, 'RU', 312420, 'Вологодская Область', 'Россия', 'Europe/Moscow'],
  'владикавказ': [43.041, 44.67, 'RU', 306258, 'Северная Осетия', 'Россия', 'Europe/Moscow'],
  'саранск': [54.185, 45.172, 'RU', 318841, 'Мордовия', 'Россия', 'Europe/Moscow'],
  'якутск': [62.031, 129.723, 'RU', 235600, 'Саха (Якутия)', 'Россия', 'Asia/Yakutsk'],
  'грозный': [43.312, 45.689, 'RU', 297137, 'Чечня', 'Россия', 'Europe/Moscow'],
  'тамбов': [52.736, 41.441, 'RU', 293661, 'Тамбовская Область', 'Россия', 'Europe/Moscow'],
  'стерлитамак': [53.638, 55.953, 'RU', 267231, 'Башкортостан', 'Россия', 'Asia/Yekaterinburg'],
  'кострома': [57.766, 40.928, 'RU', 277280, 'Костромская Область', 'Россия', 'Europe/Moscow'],
  'петрозаводск': [61.785, 34.347, 'RU', 279190, 'Карелия', 'Россия', 'Europe/Moscow'],
  'нижневартовск': [60.934, 76.553, 'RU', 244937, 'Ханты-Мансийский АО', 'Россия', 'Asia/Yekaterinburg'],
  'йошкар-ола': [56.639, 47.891, 'RU', 268272, 'Марий Эл', 'Россия', 'Europe/Moscow'],
  'новороссийск': [44.732, 37.762, 'RU', 241856, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'таганрог': [47.236, 38.905, 'RU', 279056, 'Ростовская Область', 'Россия', 'Europe/Moscow'],
  'комсомольск-на-амуре': [50.55, 137.01, 'RU', 275908, 'Хабаровский Край', 'Россия', 'Asia/Vladivostok'],
  'сыктывкар': [61.664, 50.816, 'RU', 245083, 'Коми', 'Россия', 'Europe/Moscow'],
  'нальчик': [43.498, 43.619, 'RU', 239300, 'Кабардино-Балкария', 'Россия', 'Europe/Moscow'],
  'дзержинск': [56.244, 43.455, 'RU', 233126, 'Нижегородская Область', 'Россия', 'Europe/Moscow'],
  'орск': [51.232, 58.488, 'RU', 246836, 'Оренбургская Область', 'Россия', 'Asia/Yekaterinburg'],
  'братск': [56.133, 101.614, 'RU', 256600, 'Иркутская Область', 'Россия', 'Asia/Irkutsk'],
  'благовещенск': [50.276, 127.526, 'RU', 225091, 'Амурская Область', 'Россия', 'Asia/Yakutsk'],
  'энгельс': [51.484, 46.105, 'RU', 196011, 'Саратовская область', 'Россия', 'Europe/Saratov'],
  'ангарск': [52.56, 103.914, 'RU', 243158, 'Иркутская Область', 'Россия', 'Asia/Irkutsk'],
  'королев': [55.914, 37.826, 'RU', 139798, 'Московская область', 'Россия', 'Europe/Moscow'],
  'мытищи': [55.911, 37.73, 'RU', 160542, 'Московская область', 'Россия', 'Europe/Moscow'],
  'старый оскол': [51.303, 37.846, 'RU', 226977, 'Белгородская Область', 'Россия', 'Europe/Moscow'],
  'великий новгород': [58.521, 31.271, 'RU', 222868, 'Новгородская Область', 'Россия', 'Europe/Moscow'],
  'балашиха': [55.795, 37.948, 'RU', 150103, 'Московская область', 'Россия', 'Europe/Moscow'],
  'подольск': [55.424, 37.555, 'RU', 179400, 'Московская область', 'Россия', 'Europe/Moscow'],
  'хасавюрт': [43.249, 46.586, 'RU', 126829, 'Дагестан', 'Россия', 'Europe/Moscow'],
  'бийск': [52.534, 85.197, 'RU', 215430, 'Алтайский Край', 'Россия', 'Asia/Barnaul'],
  'псков': [57.819, 28.332, 'RU', 210501, 'Псковская Область', 'Россия', 'Europe/Moscow'],
  'прокопьевск': [53.915, 86.719, 'RU', 219000, 'Кемеровская Область-Кузбасс', 'Россия', 'Asia/Novokuznetsk'],
  'рыбинск': [58.046, 38.838, 'RU', 216724, 'Ярославская Область', 'Россия', 'Europe/Moscow'],
  'балаково': [52.026, 47.797, 'RU', 199572, 'Саратовская область', 'Россия', 'Europe/Saratov'],
  'армавир': [44.998, 41.115, 'RU', 199548, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'люберцы': [55.677, 37.893, 'RU', 154650, 'Московская область', 'Россия', 'Europe/Moscow'],
  'северодвинск': [64.558, 39.83, 'RU', 194292, 'Архангельская Область', 'Россия', 'Europe/Moscow'],
  'абакан': [53.715, 91.426, 'RU', 184168, 'Хакасия', 'Россия', 'Asia/Krasnoyarsk'],
  'норильск': [69.353, 88.203, 'RU', 140800, 'Красноярский Край', 'Россия', 'Asia/Krasnoyarsk'],
  'сызрань': [53.158, 48.468, 'RU', 189338, 'Самарская Область', 'Россия', 'Europe/Samara'],
  'петропавловск-камчатский': [53.064, 158.627, 'RU', 181216, 'Камчатский край', 'Россия', 'Asia/Kamchatka'],
  'волгодонск': [47.511, 42.153, 'RU', 167731, 'Ростовская Область', 'Россия', 'Europe/Moscow'],
  'златоуст': [55.172, 59.655, 'RU', 191366, 'Челябинская', 'Россия', 'Asia/Yekaterinburg'],
  'уссурийск': [43.805, 131.957, 'RU', 157068, 'Приморский Край', 'Россия', 'Asia/Vladivostok'],
  'каменск-уральский': [56.406, 61.933, 'RU', 182500, 'Свердловская Область', 'Россия', 'Asia/Yekaterinburg'],
  'мичуринск': [52.908, 40.482, 'RU', 93499, 'Тамбовская Область', 'Россия', 'Europe/Moscow'],
  'миасс': [55.046, 60.108, 'RU', 167500, 'Челябинская', 'Россия', 'Asia/Yekaterinburg'],
  'назрань': [43.226, 44.773, 'RU', 164131, 'Ингушетия', 'Россия', 'Europe/Moscow'],
  'елец': [52.614, 38.509, 'RU', 115688, 'Липецкая Область', 'Россия', 'Europe/Moscow'],
  'новочеркасск': [47.422, 40.094, 'RU', 166974, 'Ростовская Область', 'Россия', 'Europe/Moscow'],
  'салават': [53.383, 55.911, 'RU', 159893, 'Башкортостан', 'Россия', 'Asia/Yekaterinburg'],
  'березники': [59.409, 56.82, 'RU', 167748, 'Пермский край', 'Россия', 'Asia/Yekaterinburg'],
  'ухта': [63.569, 53.691, 'RU', 102187, 'Коми', 'Россия', 'Europe/Moscow'],
  'альметьевск': [54.904, 52.318, 'RU', 140437, 'Татарстан', 'Россия', 'Europe/Moscow'],
  'нефтекамск': [56.089, 54.264, 'RU', 126805, 'Башкортостан', 'Россия', 'Asia/Yekaterinburg'],
  'нижнекамск': [55.638, 51.815, 'RU', 234297, 'Татарстан', 'Россия', 'Europe/Moscow'],
  'елабуга': [55.762, 52.044, 'RU', 72643, 'Татарстан', 'Россия', 'Europe/Moscow'],
  'тобольск': [58.198, 68.255, 'RU', 113800, 'Тюмень', 'Россия', 'Asia/Yekaterinburg'],
  'ноябрьск': [63.193, 75.437, 'RU', 110000, 'Ямало-Ненецкий АО', 'Россия', 'Asia/Yekaterinburg'],
  'новый уренгой': [66.083, 76.633, 'RU', 94212, 'Ямало-Ненецкий АО', 'Россия', 'Asia/Yekaterinburg'],
  'магадан': [59.563, 150.802, 'RU', 92782, 'Магаданская Область', 'Россия', 'Asia/Magadan'],
  'южно-сахалинск': [46.954, 142.736, 'RU', 198973, 'Сахалин', 'Россия', 'Asia/Sakhalin'],
  'анапа': [44.895, 37.316, 'RU', 53600, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'геленджик': [44.58, 38.066, 'RU', 50715, 'Краснодарский край', 'Россия', 'Europe/Moscow'],
  'минск': [53.9, 27.567, 'BY', 1742124, 'Минск', 'Беларусь', 'Europe/Minsk'],
  'гомель': [52.434, 30.975, 'BY', 501193, 'Gomelskaya Oblast', 'Беларусь', 'Europe/Minsk'],
  'брест': [52.109, 23.717, 'BY', 347138, 'Брестская Область', 'Беларусь', 'Europe/Minsk'],
  'витебск': [55.19, 30.205, 'BY', 358927, 'Витебская Область', 'Беларусь', 'Europe/Minsk'],
  'могилев': [53.909, 30.34, 'BY', 352896, 'Могилевская область', 'Беларусь', 'Europe/Minsk'],
  'гродно': [53.676, 23.829, 'BY', 363718, 'Гродненская Область', 'Беларусь', 'Europe/Minsk'],
  'алматы': [43.252, 76.912, 'KZ', 1977011, 'Алматы', 'Казахстан', 'Asia/Almaty'],
  'астана': [51.18, 71.446, 'KZ', 1544142, 'Астана', 'Казахстан', 'Asia/Almaty'],
  'киев': [50.455, 30.524, 'UA', 2952301, 'Киев', 'Украина', 'Europe/Kyiv'],
  'харьков': [49.982, 36.255, 'UA', 1421125, 'Харьковская область', 'Украина', 'Europe/Kyiv'],
  'одесса': [46.486, 30.744, 'UA', 907000, 'Одесская область', 'Украина', 'Europe/Kyiv'],
  'ташкент': [41.265, 69.216, 'UZ', 1978028, 'Ташкент', 'Узбекистан', 'Asia/Tashkent'],
  'тбилиси': [41.691, 44.834, 'GE', 1331485, 'Тбилиси', 'Грузия', 'Asia/Tbilisi'],
  'ереван': [40.178, 44.513, 'AM', 1144700, 'Ереван', 'Армения', 'Asia/Yerevan'],
  'бишкек': [42.87, 74.59, 'KG', 900000, 'Бишкек', 'Кыргызстан', 'Asia/Bishkek'],
  'варшава': [52.23, 21.012, 'PL', 1702139, 'Мазовецкое воеводство', 'Польша', 'Europe/Warsaw'],
  'берлин': [52.524, 13.411, 'DE', 3426354, 'Берлин', 'Германия', 'Europe/Berlin'],
  'мурманск': [68.968, 33.099, 'RU', 295374, 'Мурманская область', 'Россия', 'Europe/Moscow']
};

function savedPlace(name) {
  const c = CITY_COORDS[norm(name).trim()];
  if (!c) return null;
  return { name, lat: c[0], lon: c[1], cc: c[2], pop: c[3] || 0, admin1: c[4], country: c[5], tz: c[6] };
}

const SETTLEMENT = new Set(['city', 'town', 'village', 'hamlet', 'municipality']);
async function osmLookup(name) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=ru&countrycodes=ru,by,kz&q=' + encodeURIComponent(name),
      { signal: ctl.signal, headers: { 'user-agent': 'k5-ai/3.0 (https://k5-ai.onrender.com)', accept: 'application/json' } });
    if (!r.ok) return null;
    const list = await r.json();
    const ok = (Array.isArray(list) ? list : []).filter((x) => x.lat && x.lon && SETTLEMENT.has(x.addresstype) && (x.class === 'place' || x.class === 'boundary'));
    const rank = { city: 0, town: 1, municipality: 2, village: 3, hamlet: 4 };
    ok.sort((a, b) => rank[a.addresstype] - rank[b.addresstype]);
    const b = ok[0];
    if (!b) return null;
    return { name: b.name || name, lat: +b.lat, lon: +b.lon, cc: '', pop: 0 };
  } finally { clearTimeout(timer); }
}
// Tries the word as typed, then its nominative forms («Бугульме» -> «Бугульма»).
async function osmGeocode(name) {
  const direct = await osmLookup(name);
  if (direct) return direct;
  for (const f of formsOf(norm(name))) {
    if (f === norm(name)) continue;
    const p = await osmLookup(f[0].toUpperCase() + f.slice(1));
    if (p) return p;
  }
  return null;
}

// Last resort: wttr.in finds a place by name. Accepted only if the found place name matches the asked name.
async function wttrGeocode(name) {
  try {
    const j = await fetchWithUA('https://wttr.in/' + encodeURIComponent(name) + '?format=j1', { accept: 'application/json' });
    const a = j?.nearest_area?.[0];
    if (!a || !a.latitude || !a.longitude) return null;
    const want = norm(name);
    const names = [...(a.areaName || [])].map((x) => norm(x.value));
    const hit = names.find((n) => n === want || (n.length >= 4 && want.length >= 4 && n.slice(0, 4) === want.slice(0, 4) && Math.abs(n.length - want.length) <= 2));
    if (!hit) return null;
    return { name: a.areaName[0].value, lat: +a.latitude, lon: +a.longitude, cc: '', pop: 0 };
  } catch { return null; }
}

const SYMBOL = [
  [/thunder/, 95], [/sleet/, 66], [/heavysnow/, 75], [/lightsnow/, 71], [/snow/, 73],
  [/heavyrainshowers/, 82], [/lightrainshowers/, 80], [/rainshowers/, 81],
  [/heavyrain/, 65], [/lightrain/, 61], [/rain/, 63], [/fog/, 45],
  [/cloudy/, 3], [/partlycloudy/, 2], [/fair/, 1], [/clearsky/, 0],
];
function symbolToCode(sym = '') {
  const s = String(sym).replace(/_(day|night|polartwilight)$/, '');
  if (s.startsWith('partlycloudy')) return 2;
  for (const [re, code] of SYMBOL) if (re.test(s)) return code;
  return 3;
}

async function fetchWithUA(url, headers, ms = 9000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

function tzFor(p) {
  if (p.tz) return p.tz;
  const saved = savedPlace(p.name);
  if (saved && saved.tz) return saved.tz;
  const off = Math.max(-12, Math.min(14, Math.round(p.lon / 15)));
  return off === 0 ? 'UTC' : 'Etc/GMT' + (off > 0 ? '-' : '+') + Math.abs(off);
}

// MET Norway locationforecast -> the same shape Open-Meteo returns.
async function metnoForecast(p) {
  const j = await fetchWithUA('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + p.lat.toFixed(4) + '&lon=' + p.lon.toFixed(4),
    { 'user-agent': 'k5-ai/3.0 github.com/wanted6543-coder/k5-ai', accept: 'application/json' });
  const ts = j?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error('bad metno');
  const tz = tzFor(p);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const days = new Map();
  for (const t of ts) {
    const det = t.data?.instant?.details || {};
    const temp = num(det.air_temperature);
    if (temp === null) continue;
    const key = fmt.format(new Date(t.time));
    const d = days.get(key) || { lo: temp, hi: temp, pr: 0, wind: 0, syms: {} };
    d.lo = Math.min(d.lo, temp); d.hi = Math.max(d.hi, temp);
    d.wind = Math.max(d.wind, num(det.wind_speed) || 0);
    const n1 = t.data?.next_1_hours, n6 = t.data?.next_6_hours;
    if (n1) {
      d.pr += num(n1.details?.precipitation_amount) || 0;
      const sym = n1.summary?.symbol_code; if (sym) d.syms[sym] = (d.syms[sym] || 0) + 1;
    } else if (n6) {
      d.pr += num(n6.details?.precipitation_amount) || 0;
      const sym = n6.summary?.symbol_code; if (sym) d.syms[sym] = (d.syms[sym] || 0) + 1;
    }
    days.set(key, d);
  }
  const keys = [...days.keys()].slice(0, 7);
  if (keys.length < 2) throw new Error('short metno');
  const pick = (syms) => {
    // Prefer a precipitation symbol if it appears, otherwise the most frequent one.
    const entries = Object.entries(syms);
    if (!entries.length) return 3;
    const wet = entries.filter(([s]) => /(rain|snow|sleet|thunder)/.test(s)).sort((a, b) => b[1] - a[1]);
    const top = entries.sort((a, b) => b[1] - a[1])[0];
    return symbolToCode((wet.length && wet[0][1] >= 2 ? wet[0] : top)[0]);
  };
  const cur = ts[0].data.instant.details;
  const curSym = ts[0].data.next_1_hours?.summary?.symbol_code || ts[0].data.next_6_hours?.summary?.symbol_code || '';
  return {
    current: { temperature_2m: num(cur.air_temperature), apparent_temperature: null, weather_code: symbolToCode(curSym) },
    daily: {
      time: keys,
      weather_code: keys.map((k) => pick(days.get(k).syms)),
      temperature_2m_max: keys.map((k) => days.get(k).hi),
      temperature_2m_min: keys.map((k) => days.get(k).lo),
      precipitation_sum: keys.map((k) => Math.round(days.get(k).pr * 10) / 10),
      precipitation_probability_max: keys.map(() => null),
      snowfall_sum: keys.map((k, i) => 0),
      wind_speed_10m_max: keys.map((k) => days.get(k).wind),
      wind_gusts_10m_max: keys.map(() => null),
    },
  };
}

const WTTR = [
  [/113/, 0], [/116/, 2], [/119|122/, 3], [/143|248|260/, 45], [/176|263|266|293|296/, 61], [/299|302/, 63], [/305|308/, 65],
  [/281|284|311|314|317/, 66], [/179|182|185|227|320|323|326/, 71], [/329|332|335|338/, 73], [/350|362|365|368/, 85], [/371|374|377/, 86],
  [/200|386|389|392|395/, 95], [/353/, 80], [/356/, 81], [/359/, 82],
];
function wttrToCode(c) { for (const [re, code] of WTTR) if (re.test(String(c))) return code; return 3; }

// wttr.in -> the same shape (3 days only).
async function wttrForecast(p) {
  const j = await fetchWithUA('https://wttr.in/' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) + '?format=j1', { accept: 'application/json' });
  const ws = j?.weather;
  if (!Array.isArray(ws) || !ws.length) throw new Error('bad wttr');
  const hourly = (w) => Array.isArray(w.hourly) ? w.hourly : [];
  const dayCode = (w) => {
    const codes = hourly(w).map((h) => wttrToCode(h.weatherCode));
    const wet = codes.filter((c) => c >= 51);
    return wet.length ? wet.sort((a, b) => codes.filter((x) => x === b).length - codes.filter((x) => x === a).length)[0] : (codes[Math.floor(codes.length / 2)] ?? 3);
  };
  const kmh = (x) => (num(x) === null ? null : num(x) / 3.6);
  const cur = j.current_condition?.[0];
  return {
    current: cur ? { temperature_2m: num(cur.temp_C), apparent_temperature: num(cur.FeelsLikeC), weather_code: wttrToCode(cur.weatherCode) } : null,
    daily: {
      time: ws.map((w) => w.date),
      weather_code: ws.map(dayCode),
      temperature_2m_max: ws.map((w) => num(w.maxtempC)),
      temperature_2m_min: ws.map((w) => num(w.mintempC)),
      precipitation_sum: ws.map((w) => hourly(w).reduce((a, h) => a + (num(h.precipMM) || 0), 0)),
      precipitation_probability_max: ws.map(() => null),
      snowfall_sum: ws.map((w) => num(w.totalSnow_cm) || 0),
      wind_speed_10m_max: ws.map((w) => Math.max(0, ...hourly(w).map((h) => kmh(h.windspeedKmph) || 0))),
      wind_gusts_10m_max: ws.map((w) => Math.max(0, ...hourly(w).map((h) => kmh(h.WindGustKmph) || 0))),
    },
  };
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
  let j;
  try {
    j = await fetchJson(GEO + '?name=' + encodeURIComponent(name) + '&language=ru&count=10&format=json');
  } catch (e) {
    const saved = exact ? savedPlace(name) : null;
    if (saved) return saved;
    const osm = await osmGeocode(name).catch(() => null);
    if (osm) { geoCache.set(key, osm); return osm; }
    for (const f of [name, ...formsOf(norm(name))]) {
      const w = await wttrGeocode(f);
      if (w) { geoCache.set(key, w); return w; }
    }
    throw e;
  }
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
  let firstError;
  try {
    const j = await fetchJson(url);
    if (!j || !j.daily || !Array.isArray(j.daily.time) || !j.daily.time.length) throw new Error('bad forecast');
    return j;
  } catch (e) { firstError = e; }
  try { return await metnoForecast(p); } catch (e) { console.error('Weather fallback MET Norway failed:', e.message); }
  try { return await wttrForecast(p); } catch (e) { console.error('Weather fallback wttr.in failed:', e.message); }
  throw firstError;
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
