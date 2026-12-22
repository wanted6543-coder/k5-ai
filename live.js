// Internet access for every model (Auto, Gemini, GigaChat, OpenRouter, NVIDIA).
// The server knows the real date and, when a question needs fresh facts, fetches
// current data itself and puts it into the prompt. No paid search API is used:
// - official currency rates of the Bank of Russia (cbr-xml-daily.ru)
// - fresh news headlines (Google News RSS, Russian edition)
// - web search snippets (Bing RSS results)

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const FETCH_MS = 7000;
const cache = new Map();

function norm(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е');
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function clean(s) {
  return decodeEntities(decodeEntities(String(s || '')).replace(/<[^>]+>/g, ' ')).replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function getText(url, ms = FETCH_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' }, signal: ctrl.signal });
    if (!res.ok) throw new Error('http ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// --- date -------------------------------------------------------------------

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function moscowParts(now = new Date()) {
  const f = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: 'numeric', day: 'numeric',
    weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), weekday: p.weekday, hour: p.hour === '24' ? '00' : p.hour, minute: p.minute };
}

export function moscowDateText(now = new Date()) {
  const p = moscowParts(now);
  return p.weekday + ', ' + p.day + ' ' + MONTHS[p.month - 1] + ' ' + p.year + ' года, ' + p.hour + ':' + p.minute + ' по Москве';
}

// Added to the system instruction of every provider on every request.
export function dateSystemNote(now = new Date()) {
  const p = moscowParts(now);
  return '\n\nТекущие дата и время (точные, с часов сервера): ' + moscowDateText(now) + '. Сейчас ' + p.year + ' год. '
    + 'Если спрашивают, какой сейчас год, какое сегодня число, какой день недели, месяц или время, отвечай только по этой дате. '
    + 'Не называй год или дату из своей памяти: твои обучающие данные устарели. '
    + 'Свежие сведения из интернета сервер может приложить к вопросу водителя отдельным блоком «Свежие данные из интернета»: тогда отвечай по этому блоку и называй дату данных, если она там есть. Если блока нет и вопрос требует свежих данных (новости, курсы, цены, счёт матча), не выдумывай цифры и события, честно скажи, что свежих данных сейчас нет.';
}

// Question only about the date / year / weekday / time: answer from the server clock, no model needed.
export function dateOnlyReply(text = '') {
  const t = norm(text).replace(/[^а-яa-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 80) return '';
  const asks = /(?:как(?:ой|ое|ая)|что за|скажи|подскажи|назови)\s+(?:сейчас\s+|сегодня\s+)?(?:год|число|дата|день|месяц|время)|как(?:ой|ое)\s+(?:сегодня\s+|сейчас\s+)?(?:день недели|число|дата)|котор(?:ый|ое)\s+(?:сейчас\s+)?(?:час|время)|сколько\s+(?:сейчас\s+)?времени|сегодня\s+(?:какое|какой)\s+(?:число|день)|какой\s+(?:сейчас\s+)?год|какое\s+(?:сейчас\s+)?(?:число|время)/;
  if (!asks.test(t)) return '';
  // Not a pure date question if it is about something else (car year, service date, etc.).
  if (/(?:выпуск|машин|камаз|к5|тягач|производств|модель|то\b|рожден|праздник|зарплат|рейс|когда)/.test(t)) return '';
  const rest = t.replace(/(?:а|и|ну|слушай|брат|подскажи|скажи|назови|пожалуйста|мне|сейчас|сегодня|какой|какая|какое|что|за|год|число|дата|день|недели|месяц|время|который|которое|час|сколько|времени|у нас|там|идет|идет|на|дворе)/g, ' ').trim();
  if (rest.length > 0) return '';
  const p = moscowParts();
  const date = p.weekday + ', ' + p.day + ' ' + MONTHS[p.month - 1] + ' ' + p.year + ' года';
  if (/(?:час|времен)/.test(t) && !/(?:год|число|дата|день)/.test(t)) return 'Сейчас ' + p.hour + ':' + p.minute + ' по Москве, ' + date + '.';
  if (/год/.test(t) && !/(?:число|дата|день|месяц)/.test(t)) return 'Сейчас ' + p.year + ' год. Сегодня ' + date + '.';
  return 'Сегодня ' + date + ', ' + p.hour + ':' + p.minute + ' по Москве.';
}

// --- what needs the internet --------------------------------------------------

const CURRENCY_RE = /(?:курс\w*\s+(?:валют|доллар|евро|юан|рубл)|курс\s+(?:цб|центробанк)|(?:доллар|евро|юан)\w*\s+(?:сегодня|сейчас|к рублю|стоит|почем)|сколько\s+(?:сейчас\s+|сегодня\s+)?стоит\s+(?:доллар|евро|юан)|(?:доллар|евро|юан)\w*\s+(?:сегодня|сейчас))/;
const NEWS_RE = /(?:новост|что\s+(?:нового|происходит|случилось|слышно)\s+(?:в\s+мире|в\s+стране|в\s+россии|на\s+дорогах|у\s+дальнобойщиков|у\s+водителей)|свеж\w*\s+(?:новост|событ)|последн\w*\s+(?:новост|событ))/;
const LIVE_RE = /(?:сейчас|сегодня|вчера|завтра|на данный момент|в данный момент|актуальн|свеж|последн|нынче|в этом году|в 202\d|счет\s+(?:матч|игр)|кто\s+(?:выиграл|победил|стал чемпион)|результат\w*\s+(?:матч|игр|выбор)|кто\s+(?:сейчас\s+)?(?:президент|премьер|министр|губернатор|мэр|тренер)|сколько\s+(?:сейчас\s+|сегодня\s+)?стоит|цен[аыу]\s+(?:на\s+)?(?:бензин|дизел|топлив|газ|солярк)|почем\s+(?:бензин|дизел|топлив|солярк)|пробк|дтп\s+на|перекрыт|закрыт\w*\s+(?:трасс|дорог|мост|границ)|обстановк\w*\s+на\s+(?:трасс|дорог)|ситуаци\w*\s+на\s+(?:трасс|дорог|границ)|штраф\w*\s+(?:сейчас|в 202|новые)|новые\s+(?:правил|закон|штраф|требован)|платон\w*\s+(?:тариф|сколько)|когда\s+(?:выйдет|выходит|начн|откро|закро)|расписани|выйдет\s+ли)/;
const POLITICS_RE = /(?:политик|выбор[ыаов]|президент|путин|госдум|депутат|правительств|министр|войн|сво\b|санкци|украин|зеленск|трамп|парт(?:ия|ии))/;

export function liveNeed(text = '') {
  const t = norm(text);
  if (!t || t.length > 500) return null;
  if (CURRENCY_RE.test(t)) return 'currency';
  const topic = topicNews(t);
  if (topic) return topic;
  if (NEWS_RE.test(t)) return 'news';
  if (LIVE_RE.test(t)) return 'web';
  return null;
}

export function isPolitics(text = '') {
  return POLITICS_RE.test(norm(text));
}

// Follow-up like «а евро?» after a live-data question.
export function followUpNeed(text = '', history = []) {
  const t = String(text || '').trim();
  if (!t || t.length > 40) return null;
  const prev = [...(history || [])].reverse().find((h) => h && h.role === 'user' && typeof h.text === 'string');
  if (!prev) return null;
  const need = liveNeed(prev.text);
  if (!need) return null;
  if (need === 'currency' && /(?:евро|доллар|юан|рубл|фунт|лир|тенге)/.test(norm(t))) return 'currency';
  if (/^(?:а|и|ну а)\s/i.test(t)) return need;
  return null;
}


// --- topic news: KAMAZ and truck repair ---------------------------------------
// «свежие новости по КамАЗу», «что нового по ремонту КамАЗ К5», «новости по ремонту»,
// отзывные кампании / сервисные бюллетени, if phrased as news.
const NEWSY_RE = /(?:новост|что\s+(?:нового|слышно|там|изменилось)|нового\s+(?:по|в|у|о|про)|свеж|последн|актуальн|изменени)/;
const KAMAZ_RE = /(?:кам[аa]з|kamaz|к5|k5)/;
const REPAIR_RE = /(?:ремонт|сервис|техобслуж|техническ\w*\s+обслуживан|обслуживан|отзывн|отзыв\w*\s+(?:кампан|авто)|бюллетен|\bто\b|запчаст)/;
const HOWTO_RE = /(?:^|\s)как\s+(?:поменять|заменить|отремонтировать|снять|поставить|проверить|сделать|починить|отрегулировать|прокачать|поменять)/;

export function topicNews(text = '') {
  const t = norm(text);
  if (!t || HOWTO_RE.test(t) || !NEWSY_RE.test(t)) return null;
  const kamaz = KAMAZ_RE.test(t);
  const repair = REPAIR_RE.test(t);
  if (kamaz && repair) return 'kamaz-repair-news';
  if (repair) return 'repair-news';
  if (kamaz) return 'kamaz-news';
  return null;
}

const FOREIGN_RE = /(?:украин|укрпочт|гривн|гривен|хмельницк|киев|informator.ua|казахстан|акмолин|степногорск|nur\.kz|узбекистан|беларус|белорус|вьетнам|донг|кыргыз|abw.by|belta|таджик|армени|грузи[яи]|молдов|польш|литв|латви|эстони|сша|европ|кита[йея]\w*\s+рынок|мали|иран|турци)/;
const ACCIDENT_RE = /(?:сбил|столкн|дтп|насмерть|больниц|пострадал|погиб|загорел|пожар|врезал|задавил|влетел|ожог|опрокинул|авари|изъял|задерж|суд|пьян|угон|труп|убил|убий|криминал|группировк|мошенн|похит)/;
const SPORT_RE = /(?:футбол|матч|тренер|лига пари|экипаж|гонк|камаз-мастер|кубок|дисквалифи|спорт|баха|ралли)/;
const KAMAZ_WORD_RE = /(?:кам[аa]з|kamaz|к5|k5|челнинск\w*\s+автогигант|автогигант)/;
const REPAIR_WORD_RE = /(?:ремонт|сервис|сто\b|запчаст|техобслуж|обслуживан|поломк|ломает|дилер|автосервис|диагност|гарант|отзывн|бюллетен)/;
const TRUCK_WORD_RE = /(?:грузов|камаз|kamaz|фур|комтранс|тягач|коммерческ\w*\s+авто|большегруз|дальнобо)/;
const BUILDING_RE = /(?:вагон|поезд|железнодорож|квартир|школ|фасад|дорог|дом[аеу]?\b|осаго|больниц|поликлиник|здани|подъезд|крыш|детск\w*\s+сад|мост|колледж|библиотек|театр|музе|храм|жкх|капремонт|капитальн)/;
const GAME_RE = /(?:ets2|euro truck|simulator|симулятор|steam|playstation|xbox|видеоигр|компьютерн\w*\s+игр|для игры)/;
function headlineOf(t) { return String(t || '').replace(/\s+[-–—]\s+[^-–—]+$/, ''); }
const TOPIC_STOP = new Set(['камаз','камаза','камазе','камазу','камазы','начал','начала','начали','запустил','запустили','россии','российских','грузовиков','грузовики']);
function topicTokens(t) { return new Set(norm(headlineOf(t)).replace(/[^а-яa-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 4 && !TOPIC_STOP.has(w)).map((w) => w.slice(0, 5))); }
function similarStory(a, b) { const A = topicTokens(a), B = topicTokens(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n >= 2; }
const DIGEST_RE = /(?:пока вы работали|главные новости в россии|все новости на сегодня|новости и информация о компании|дайджест|итоги дня)/;

async function googleNews(q, period) {
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' ' + period) + '&hl=ru&gl=RU&ceid=RU:ru';
  return cached('gn:' + period + ':' + q, 10 * 60_000, async () => rssItems(await getText(url)));
}
async function bingNews(q) {
  const url = 'https://www.bing.com/news/search?format=rss&setlang=ru&q=' + encodeURIComponent(q);
  return cached('bnews:' + q, 10 * 60_000, async () => rssItems(await getText(url)));
}

function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const x of items) {
    const key = norm(x.title).replace(/\s+-\s+[^-]+$/, '').replace(/[^а-яa-z0-9]+/g, ' ').trim().slice(0, 70);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(x);
  }
  return out;
}

async function topicNewsBlock(need) {
  const repair = need !== 'kamaz-news';
  const kamaz = need !== 'repair-news';
  const jobs = [];
  if (need === 'kamaz-news') {
    jobs.push(googleNews('КАМАЗ', 'when:30d'), googleNews('КамАЗ К5', 'when:30d'), googleNews('КамАЗ новости', 'when:14d'), bingNews('КАМАЗ'));
  } else if (need === 'kamaz-repair-news') {
    jobs.push(googleNews('ремонт грузовиков', 'when:60d'), googleNews('сервис грузовиков СТО', 'when:90d'), googleNews('КамАЗ сервис ремонт запчасти', 'when:90d'), googleNews('запчасти для грузовиков', 'when:60d'), bingNews('ремонт грузовиков'), bingNews('КамАЗ ремонт сервис'));
  } else {
    jobs.push(googleNews('ремонт грузовиков', 'when:60d'), googleNews('сервис грузовиков СТО', 'when:90d'), googleNews('запчасти для грузовиков', 'when:60d'), bingNews('ремонт грузовиков'));
  }
  const lists = await Promise.all(jobs.map((j) => j.catch((e) => { console.error('Topic news failed:', e?.message || e); return []; })));
  let items = dedupe(lists.flat().filter((x) => x.title));
  items = items.filter((x) => {
    const h = norm(x.title + ' ' + (x.description || ''));
    const title = norm(headlineOf(x.title));
    if (GAME_RE.test(h)) return false;
    if (tooOld(x.pubDate, 120)) return false;
    if (FOREIGN_RE.test(h) || ACCIDENT_RE.test(title) || SPORT_RE.test(title) || DIGEST_RE.test(title)) return false;
    if (need === 'kamaz-news') return KAMAZ_WORD_RE.test(title);
    if ((BUILDING_RE.test(title) && !TRUCK_WORD_RE.test(title)) || /(?:мост|дорог|трасс)\S*.{0,60}ремонт|ремонт\S*\s+(?:дорог|мост)/.test(title)) return false;
    if (!REPAIR_WORD_RE.test(h) || !TRUCK_WORD_RE.test(h)) return false;
    return true;
  });
  // Repair news about KAMAZ first when the driver asked about KAMAZ.
  const score = (x) => (kamaz && repair && KAMAZ_WORD_RE.test(norm(x.title)) ? 1 : 0);
  items.sort((a, b) => score(b) - score(a) || (new Date(b.pubDate).getTime() || 0) - (new Date(a.pubDate).getTime() || 0));
  const uniq = [];
  for (const x of items) { if (!uniq.some((u) => similarStory(u.title, x.title))) uniq.push(x); }
  items = uniq.slice(0, 9);
  if (!items.length) return null;
  const label = need === 'kamaz-news' ? 'новости о КАМАЗе' : (need === 'kamaz-repair-news' ? 'новости о ремонте и сервисе грузовиков, в том числе КАМАЗ' : 'новости о ремонте и сервисе грузовиков');
  return {
    text: 'Свежие ' + label + ' (российские новости, происшествия, спорт и новости других стран убраны):\n'
      + items.map((x) => '- [' + (ruDate(x.pubDate) || 'дата не указана') + '] ' + x.title + (x.description && !norm(x.description).startsWith(norm(headlineOf(x.title)).slice(0, 40)) && !/^Маркет - /.test(x.description) ? ': ' + x.description.slice(0, 220) : '')).join('\n')
      + '\n\nКак отвечать на этот вопрос (служебная пометка): перечисли 3–6 самых подходящих новостей из списка, каждую с датой, коротко и конкретно, без названий сайтов. Не пиши общими словами вроде «выходят корпоративные дайджесты». Ничего не добавляй от себя.'
      + (repair ? ' Если водитель спрашивает про ремонт КАМАЗ К5, а отдельных новостей именно об этом в списке нет, скажи это одной фразой и приведи новости про ремонт и сервис грузовиков.' : ''),
    sources: items.slice(0, 5).map((x) => ({ title: x.title.slice(0, 120), uri: x.link })).filter((s) => /^https?:/.test(s.uri)),
  };
}

// --- sources ----------------------------------------------------------------

const CUR_NAMES = { USD: 'доллар США', EUR: 'евро', CNY: 'китайский юань', KZT: 'казахстанский тенге', BYN: 'белорусский рубль', TRY: 'турецкая лира', GBP: 'фунт стерлингов' };

async function cbrRates() {
  return cached('cbr', 30 * 60_000, async () => {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      let buf;
      try {
        const res = await fetch('https://www.cbr.ru/scripts/XML_daily.asp', { headers: { 'User-Agent': UA }, signal: ctrl.signal });
        if (!res.ok) throw new Error('http ' + res.status);
        buf = await res.arrayBuffer();
      } finally { clearTimeout(timer); }
      const xml = new TextDecoder('windows-1251').decode(buf);
      const date = (xml.match(/<ValCurs[^>]*Date="([^"]+)"/) || [])[1] || '';
      const val = {};
      for (const m of xml.matchAll(/<Valute[^>]*>([\s\S]*?)<\/Valute>/g)) {
        const code = (m[1].match(/<CharCode>(\w+)<\/CharCode>/) || [])[1];
        const nom = Number((m[1].match(/<Nominal>(\d+)<\/Nominal>/) || [])[1] || 1);
        const v = Number(((m[1].match(/<Value>([\d,]+)<\/Value>/) || [])[1] || '').replace(',', '.'));
        if (code && v) val[code] = { nominal: nom, value: v };
      }
      if (!val.USD) throw new Error('no USD');
      return { date, val, prev: false };
    } catch (e) {
      console.error('CBR xml failed, trying mirror:', e?.message || e);
      const d = JSON.parse(await getText('https://www.cbr-xml-daily.ru/daily_json.js', 8000));
      const val = {};
      for (const [code, v] of Object.entries(d.Valute || {})) val[code] = { nominal: v.Nominal, value: v.Value, previous: v.Previous };
      const dt = moscowParts(new Date(d.Date));
      return { date: String(dt.day).padStart(2, '0') + '.' + String(dt.month).padStart(2, '0') + '.' + dt.year, val, prev: true };
    }
  });
}

async function currencyBlock(question) {
  const data = await cbrRates();
  const t = norm(question);
  const want = { USD: /доллар/, EUR: /евро/, CNY: /юан/, KZT: /тенге/, BYN: /белорус/, TRY: /лир/, GBP: /фунт/ };
  let codes = Object.keys(want).filter((c) => want[c].test(t));
  if (!codes.length) codes = ['USD', 'EUR', 'CNY'];
  const lines = codes.map((c) => {
    const v = data.val[c];
    if (!v) return null;
    let tail = '';
    if (v.previous) {
      const diff = (v.value - v.previous) / v.nominal;
      tail = ', к предыдущему курсу ' + (Math.abs(diff) < 0.00005 ? 'без изменений' : (diff > 0 ? 'вырос на ' : 'снизился на ') + Math.abs(diff).toFixed(4).replace('.', ',') + ' руб.');
    }
    return '- ' + CUR_NAMES[c] + ' (' + c + '): ' + (v.value / v.nominal).toFixed(4).replace('.', ',') + ' руб.' + (v.nominal > 1 ? ' за ' + v.nominal : '') + tail;
  }).filter(Boolean);
  if (!lines.length) return null;
  const [dd, mm, yy] = data.date.split('.');
  const dateText = dd ? Number(dd) + ' ' + MONTHS[Number(mm) - 1] + ' ' + yy + ' года' : 'сегодня';
  return {
    text: 'Официальные курсы Банка России на ' + dateText + ' (источник: ЦБ РФ):\n' + lines.join('\n'),
    sources: [{ title: 'ЦБ РФ, курсы валют', uri: 'https://www.cbr.ru/currency_base/daily/' }],
  };
}

function rssItems(xml) {
  const out = [];
  for (const it of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const body = it[1];
    const pick = (tag) => {
      const m = body.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
      return m ? clean(m[1]) : '';
    };
    out.push({ title: pick('title'), link: pick('link'), description: pick('description'), pubDate: pick('pubDate'), source: pick('source') });
  }
  return out;
}

function tooOld(s, days) {
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && Date.now() - d.getTime() > days * 86400_000;
}

function ruDate(s) {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const p = moscowParts(d);
  return p.day + ' ' + MONTHS[p.month - 1] + ' ' + p.year;
}

async function newsBlock(question, recent = true) {
  const q = searchQuery(question);
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + (recent ? ' when:7d' : ' when:1y')) + '&hl=ru&gl=RU&ceid=RU:ru';
  const items = await cached('news:' + (recent ? 'w:' : 'y:') + q, 10 * 60_000, async () => rssItems(await getText(url)));
  const fresh = relevant(q, items.filter((x) => x.title && !tooOld(x.pubDate, recent ? 10 : 370))).slice(0, 8);
  if (!fresh.length) return null;
  return {
    text: 'Свежие заголовки новостей по запросу «' + q + '» (поиск новостей Google, ' + (recent ? 'за последнюю неделю' : 'за последний год') + '):\n'
      + fresh.map((x) => '- [' + (ruDate(x.pubDate) || 'дата не указана') + '] ' + x.title).join('\n'),
    sources: fresh.slice(0, 5).map((x) => ({ title: x.title.slice(0, 120), uri: x.link })).filter((s) => /^https?:/.test(s.uri)),
  };
}

const STOP = new Set(['какой','какая','какие','какое','сейчас','сегодня','вчера','скажи','подскажи','пожалуйста','мне','что','кто','где','когда','как','сколько','есть','ли','это','про','для','или','the','what','who']);
function stems(s) {
  return norm(s).replace(/[^а-яa-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => w.slice(0, Math.max(4, w.length - 2)));
}
function relevant(question, items) {
  const qs = stems(question);
  if (!qs.length) return items;
  return items.filter((x) => { const h = norm(x.title + ' ' + x.description); const n = qs.filter((q) => h.includes(q)).length; return n >= Math.max(1, Math.ceil(qs.length / 2)); });
}
function searchQuery(question) {
  return String(question).replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:а|и|ну|слушай|брат|подскажи|скажи|расскажи|пожалуйста)\s+)+/i, '').trim().slice(0, 200);
}

async function bingNewsBlock(question) {
  const q = searchQuery(question);
  const url = 'https://www.bing.com/news/search?format=rss&setlang=ru&q=' + encodeURIComponent(q);
  const items = await cached('bnews:' + q, 10 * 60_000, async () => rssItems(await getText(url)));
  const hits = relevant(q, items.filter((x) => x.title && !tooOld(x.pubDate, 60))).slice(0, 6);
  if (!hits.length) return null;
  return {
    text: 'Свежие новости по запросу «' + q + '» (новости Bing):\n'
      + hits.map((x) => '- ' + (ruDate(x.pubDate) ? '[' + ruDate(x.pubDate) + '] ' : '') + x.title + (x.description ? ': ' + x.description.slice(0, 250) : '')).join('\n'),
    sources: hits.slice(0, 4).map((x) => ({ title: x.title.slice(0, 120), uri: x.link })).filter((s) => /^https?:/.test(s.uri)),
  };
}

async function webBlock(question) {
  const q = searchQuery(question);
  const url = 'https://www.bing.com/search?format=rss&setlang=ru&cc=RU&q=' + encodeURIComponent(q);
  const items = await cached('web:' + q, 10 * 60_000, async () => rssItems(await getText(url)));
  const hits = relevant(q, items.filter((x) => x.title)).slice(0, 7);
  if (!hits.length) return null;
  return {
    text: 'Результаты поиска в интернете по запросу «' + q + '» (получены сейчас):\n'
      + hits.map((x) => '- ' + x.title + (x.pubDate && ruDate(x.pubDate) ? ' [' + ruDate(x.pubDate) + ']' : '') + (x.description ? ': ' + x.description.slice(0, 300) : '') + ' (' + hostOf(x.link) + ')').join('\n'),
    sources: hits.slice(0, 5).map((x) => ({ title: x.title.slice(0, 120), uri: x.link })).filter((s) => /^https?:/.test(s.uri)),
  };
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// Returns { text, sources, kind } or null.
export async function liveContext(question, need) {
  const started = Date.now();
  try {
    const jobs = [];
    let haveCbr = false;
    if (need === 'currency') {
      const cbr = await currencyBlock(question).catch((e) => { console.error('Live currency failed:', e?.message || e); return null; });
      if (cbr) { jobs.push(Promise.resolve(cbr)); haveCbr = true; }
    }
    if (need === 'kamaz-news' || need === 'repair-news' || need === 'kamaz-repair-news') {
      const tb = await topicNewsBlock(need).catch((e) => { console.error('Topic news failed:', e?.message || e); return null; });
      if (!tb) return null;
      console.log('Live data:', need, (Date.now() - started) + 'ms');
      return { kind: need, sources: tb.sources, text: '\n\nСвежие данные из интернета (служебный блок, получены сервером только что; ссылки и названия сайтов в ответе не пиши):\n' + tb.text };
    }
    const recent = need === 'news' || /(?:сегодня|сейчас|последн|свеж|вчера|на этой неделе)/.test(norm(question));
    if (!haveCbr) {
      jobs.push(newsBlock(question, recent).catch((e) => { console.error('Live news failed:', e?.message || e); return null; }));
      jobs.push(bingNewsBlock(question).catch((e) => { console.error('Live bing news failed:', e?.message || e); return null; }));
    }
    const blocks = (await Promise.all(jobs)).filter(Boolean);
    if (!blocks.length) return null;
    const sources = [];
    for (const b of blocks) for (const s of b.sources) if (!sources.some((x) => x.uri === s.uri)) sources.push(s);
    console.log('Live data:', need, 'blocks=' + blocks.length, (Date.now() - started) + 'ms');
    return {
      kind: need,
      sources,
      text: '\n\nСвежие данные из интернета (служебный блок, получены сервером только что; отвечай по ним, если они относятся к вопросу; если данные друг другу противоречат, бери официальный источник или самые свежие по дате; чего здесь нет, не выдумывай; ссылки и названия сайтов в ответе не пиши):\n'
        + blocks.map((b) => b.text).join('\n\n'),
    };
  } catch (e) {
    console.error('Live data failed:', e?.message || e);
    return null;
  }
}
