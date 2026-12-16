import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Answers about NATCAR addresses, offices and branches come only from public/natcar-data.json.
// No model is asked, so nothing can be invented.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let D = null;
try {
  D = JSON.parse(readFileSync(path.join(__dirname, 'public', 'natcar-data.json'), 'utf8'));
} catch {
  console.error('NATCAR data not loaded; continuing without it');
}

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();

const COMPANY = /(natcar|наткар\S*|наткор\S*|нэткар\S*|нат кар|национальн\S*\s+перевозчик\S*)/;
const OURS = /(наш\S*|мо[еяию]\S*|ваш\S*)\s+(фирм\S*|компани\S*|контор\S*|работодател\S*|офис\S*|филиал\S*|парк\S*|баз\S*|терминал\S*|юр\S*)/;
const WHERE = /(адрес\S*|где|находит\S*|находят\S*|располож\S*|распологж\S*|как\s+добрат\S*|куда\s+ехат\S*|куда\s+приезжат\S*|местонахожд\S*|город\S*|точк\S*)/;
const PLACE = /(филиал\S*|офис\S*|контор\S*|головн\S*|штаб\S*|юр\s*адрес\S*|юридическ\S*|терминал\S*|парк\S*|баз\S*|площадк\S*|представительств\S*|контакт\S*)/;
const OTHER_CITIES = ['казан','нижн','челябинск','уфа','уфе','пермь','перми','омск','воронеж','волгоград','красноярск','тюмен','набережн','челн','тольятти','иркутск','хабаровск','владивосток','саратов','калининград','ижевск','ярославл','тула','туле','рязан','липецк','кемерово','барнаул','оренбург','пенза','пензе','курск','брянск','смоленск','архангельск','мурманск','сочи','минск','алматы','астан','ставрополь','махачкал','владимир','иваново','белгород','орел','орле','кострома','калуга','калуге','томск','чебоксар','киров'];

function cityList(items, field = 'address') {
  return items.map((x) => '- **' + x.city + '**: ' + x[field]).join('\n');
}

function findCity(t, items) {
  return items.filter((x) => x.stems.some((s) => new RegExp('(^| )' + s).test(t)));
}

// True when the text (or the short follow-up after an earlier NATCAR-address question) asks about NATCAR places.
export function isNatcarPlaceQuestion(text, history = []) {
  if (!D) return false;
  const t = norm(text);
  if (!t || t.length > 200) return false;
  const company = COMPANY.test(t) || OURS.test(t);
  const ask = WHERE.test(t);
  const place = PLACE.test(t);
  if (company && (ask || place)) return true;
  const knownCity = [...D.offices, ...D.branches, D.drone_base].some((x) => x.stems.some((s) => new RegExp('(^| )' + s).test(t))) || OTHER_CITIES.some((c) => t.includes(c));
  const truckTerms = /(камаз|двигател|кабин|масл|тормоз|лампа|предохран|реле|ремонт|сервис|запчаст)/.test(t);
  if (!company && !truckTerms) {
    const listAsk = /(какие|список|сколько|есть|назови|покажи|перечисл|расскажи)/.test(t);
    if (/(филиал|офис|контор|головн|юридическ|юр адрес)/.test(t) && (ask || listAsk || knownCity)) return true;
    if (/(парк|баз|терминал|площадк)/.test(t) && knownCity && (ask || listAsk)) return true;
    if (/беспилот/.test(t) && /(баз|парк|площадк)/.test(t) && ask) return true;
  }
  // follow-up: "а в Самаре?" / "а в Казани?" right after a NATCAR address answer
  const last = (Array.isArray(history) ? history : []).slice(-2).filter((h) => h && h.role === 'user' && typeof h.text === 'string').pop();
  if (last && t.split(' ').length <= 8 && (/^а\s/.test(t) || /(филиал|офис|парк|баз)/.test(t))) {
    const known = [...D.offices, ...D.branches, D.drone_base].some((x) => x.stems.some((s) => t.includes(s)));
    const other = OTHER_CITIES.some((c) => t.includes(c));
    if ((known || other) && isNatcarPlaceQuestion(last.text, [])) return true;
  }
  return false;
}

export function natcarReply(text) {
  const t = norm(text);
  const wantsOffice = /(офис|головн|юр|юридическ|штаб|контор|контакт|телефон|почт)/.test(t);
  const wantsBranch = /(филиал|парк|баз|терминал|площадк|стоянк|депо)/.test(t);
  const offices = findCity(t, D.offices);
  const branches = findCity(t, D.branches);
  const drone = D.drone_base.stems.some((s) => t.includes(s)) || /беспилот/.test(t);
  const otherCity = OTHER_CITIES.find((c) => t.includes(c));

  if (otherCity && !offices.length && !branches.length && !drone) {
    return 'В этом городе офиса или филиала NATCAR в моём списке нет, выдумывать адрес не буду.\n\nЧто у меня есть:\n- Офисы: Москва, Санкт-Петербург, Краснодар, Екатеринбург, Новосибирск, Самара, Ногинск.\n- Филиалы (парки и базы): Ногинск, Екатеринбург, Краснодар, Толмачёво под Новосибирском, Ростов-на-Дону.\n\nСкажи город, и я дам точный адрес. Если нужной точки нет в списке, уточни у диспетчера.';
  }

  if (drone && !offices.length && !branches.length) {
    return '**База беспилотных грузовиков NATCAR**, Коломно: ' + D.drone_base.address + '.';
  }

  if (offices.length || branches.length) {
    const parts = [];
    for (const c of [...new Set([...offices, ...branches].map((x) => x.city))]) {
      const o = offices.find((x) => x.city === c);
      const b = branches.find((x) => x.city === c);
      const lines = [];
      if (o && (wantsOffice || !wantsBranch || !b)) lines.push('Офис: ' + o.address);
      if (b && (wantsBranch || !wantsOffice || !o)) lines.push('Филиал (парк и база): ' + b.address);
      if (wantsBranch && !wantsOffice && !b) lines.push('Филиала (парка или базы) в этом городе в моём списке нет, есть только офис, адрес выше.');
      if (wantsOffice && !wantsBranch && !o) lines.push('Офиса в этом городе в моём списке нет, есть только филиал, адрес выше.');
      parts.push('**' + c + '**\n' + lines.map((l) => '- ' + l).join('\n'));
    }
    return parts.join('\n\n');
  }

  if (wantsBranch && !wantsOffice) {
    return 'Филиалы NATCAR (парки и базы):\n' + cityList(D.branches) + '\n- **Коломно** (база беспилотных грузовиков): ' + D.drone_base.address + '\n\nКакой город нужен подробнее?';
  }
  if (wantsOffice && !wantsBranch && /(офис|контор)/.test(t) && !/(головн|юр|штаб|главн)/.test(t) && !/(адрес|где|находит)/.test(t)) {
    return 'Офисы NATCAR:\n' + cityList(D.offices);
  }
  if (/(головн|юр|штаб|главн|центральн)/.test(t) || (!wantsBranch && !/(офис|контор)/.test(t)) || (wantsOffice && !wantsBranch)) {
    let r = '**Головной офис NATCAR** (он же юридический адрес): ' + D.legal + '.\nТелефон: ' + D.phone + ', почта: ' + D.email + '.';
    r += '\n\nЕсть ещё офисы в Санкт-Петербурге, Краснодаре, Екатеринбурге, Новосибирске, Самаре и Ногинске, а парки и базы в Ногинске, Екатеринбурге, Краснодаре, Толмачёво и Ростове-на-Дону. Скажи город, дам адрес.';
    return r;
  }
  return 'Офисы NATCAR:\n' + cityList(D.offices) + '\n\nФилиалы (парки и базы):\n' + cityList(D.branches) + '\n- **Коломно** (база беспилотных грузовиков): ' + D.drone_base.address;
}


// ---- dialogue-wide NATCAR topic ----------------------------------------------------------------
// Once the dialogue is about NATCAR places, short follow-ups («а телефон там есть?», «а в Новосибирске?»)
// are answered from the saved list too, so no model can invent a street or a phone.
const ALL_PLACES = () => [...D.offices, ...D.branches, D.drone_base];
function mentionsSavedPlace(text) {
  const s = String(text || '');
  return s.includes('NATCAR') && (ALL_PLACES().some((x) => s.includes(x.address)) || s.includes(D.phone) || /в моём списке/.test(s));
}
export function natcarTopic(history = []) {
  const h = (Array.isArray(history) ? history : []).filter((x) => x && typeof x.text === 'string').slice(-8);
  return h.some((x) => (x.role === 'model' && mentionsSavedPlace(x.text)) || (x.role === 'user' && isNatcarPlaceQuestion(x.text, [])));
}
// last city named in the NATCAR part of the dialogue (from the bot's saved-list answers or the driver's words)
function lastCity(history) {
  // the driver's own words first: the bot's lists name many cities at once
  const h = (Array.isArray(history) ? history : []).filter((x) => x && x.role === 'user' && typeof x.text === 'string').slice(-6);
  for (let i = h.length - 1; i >= 0; i--) {
    const t = norm(h[i].text);
    const hit = [...D.offices, ...D.branches].filter((x) => x.stems.some((s) => new RegExp('(^| )' + s).test(t)));
    if (hit.length) return { city: hit[0].city.replace(/ \(.*\)$/, ''), key: t };
    const other = OTHER_CITIES.find((c) => t.includes(c));
    if (other) return { city: null, key: other };
  }
  return null;
}
const FOLLOW_CONTACT = /(телефон\S*|номер\S*|позвонит\S*|звонит\S*|почт\S*|e ?mail|емейл|имейл|мейл|контакт\S*|связат\S*)/;
const FOLLOW_PLACE = /(адрес\S*|где|находит\S*|офис\S*|филиал\S*|парк\S*|баз\S*|терминал\S*|там|тут|туда|склад\S*|проезд|как\s+добрат\S*)/;
const TRUCK_WORDS = /(камаз|к5|двигател|кабин|масл|тормоз|ламп|предохран|реле|ремонт|запчаст|шин|колес|погод|прогноз|ebs|abs|ебс|абс)/;

export function isNatcarFollowUp(text, history = []) {
  if (!D) return false;
  const t = norm(text);
  if (!t || t.length > 120 || t.split(' ').length > 12) return false;
  if (TRUCK_WORDS.test(t)) return false;
  if (!natcarTopic(history)) return false;
  const city = ALL_PLACES().some((x) => x.stems.some((s) => new RegExp('(^| )' + s).test(t))) || OTHER_CITIES.some((c) => t.includes(c));
  return FOLLOW_CONTACT.test(t) || (city && (/^а\s/.test(t) || /^(и|ну)\s/.test(t) || t.split(' ').length <= 5 || FOLLOW_PLACE.test(t))) || (FOLLOW_PLACE.test(t) && (/^а\s/.test(t) || /(^| )(там|тут|туда)( |$)/.test(t)));
}

export function natcarFollowReply(text, history = []) {
  const t = norm(text);
  const named = findCity(t, D.offices).length || findCity(t, D.branches).length || D.drone_base.stems.some((s) => t.includes(s)) || OTHER_CITIES.some((c) => t.includes(c));
  if (FOLLOW_CONTACT.test(t)) {
    const p = named ? findCity(t, [...D.offices, ...D.branches])[0] : null;
    const last = p ? { city: p.city.replace(/ \(.*\)$/, '') } : lastCity(history);
    const where = last && last.city ? ' для точки в городе ' + last.city : '';
    let r = 'Отдельного телефона или почты' + where + ' в моём списке нет, выдумывать не буду.\n\n';
    r += 'Общие контакты NATCAR: телефон ' + D.phone + ', почта ' + D.email + '.';
    r += '\n\nНомер конкретного офиса или филиала лучше уточнить у диспетчера.';
    return r;
  }
  if (named) return natcarReply(t);
  const last = lastCity(history);
  if (last) return natcarReply((last.city || last.key) + ' ' + t);
  return natcarReply(t);
}
