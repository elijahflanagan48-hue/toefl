// Build a Sentence — 30 items: A-137…146, B-139…148, C-137…146. Idempotent (replaces these ids): node content/import/bas-new-M.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 137, B: 139, C: 137 };
const A = [
  ["Вопрос с предлогом в конце", "My brother studies medicine in Boston.", "Which university {does|he|go|to}?", "goes", "В вопросе с does смысловой глагол без окончания: does he go to. Окончание -s уже выражено в does, поэтому goes неверно."],
  ["Вопрос в Past Continuous", "I saw you at the library yesterday evening.", "Really? What {were|you|doing} there?", "did", "О действии в процессе в прошлом — Past Continuous: What were you doing? Did не сочетается с формой doing."],
  ["Повелительное наклонение с please", "The meeting room is very noisy today.", "Please {close|the door|behind|you}.", "closing", "Просьба — повелительное наклонение, глагол в начальной форме: Please close the door. Форма closing неверна."],
  ["There are + множественное число", "How big is your writing class?", "There {are|about|thirty|students} in it.", "is", "Students — множественное число, поэтому there are. There is используется с единственным числом."],
  ["Will для обещания", "Don't forget to bring my book tomorrow.", "Don't worry, I {will|bring|it}.", "bringing", "Обещание — will + глагол в начальной форме: I will bring it. После will форма bringing неверна."],
  ["Some в предложении-угощении", "I'm really hungry after that lecture.", "Would {you|like|some|cookies}?", "a", "Cookies — множественное число, поэтому some cookies. Артикль a ставится только перед существительным в единственном числе."],
  ["Отрицание в Present Simple, 3-е лицо", "Does your roommate play loud music?", "No, he {doesn't|listen|to|music} much.", "listens", "После doesn't глагол стоит в начальной форме: he doesn't listen. Окончание -s уже есть в does."],
  ["Предлог on с днём недели", "When is your dentist appointment?", "It's {on|Monday|morning} at nine.", "in", "С днями недели (и Monday morning) используется предлог on: on Monday morning. In — для месяцев, лет и частей дня без названия дня."],
  ["Превосходная степень", "Which café on campus do you like?", "The one by the library is {the|best|in|town}.", "better", "Выделяем одно из многих — превосходная степень: the best in town. Better — сравнительная степень, она не сочетается с the … in town."],
  ["Вопрос How long does it take", "I want to walk to the art museum.", "How long {does|it|take} to get there?", "do", "Подлежащее it — третье лицо единственного числа, поэтому does: How long does it take? Do используется с I, you, we, they."],
];
const B = [
  ["Косвенный вопрос с where", "My bike was gone this morning.", "Do you remember {where|you|left|it}?", "did", "В косвенном вопросе прямой порядок слов и без вспомогательного глагола: where you left it. Did здесь лишний."],
  ["Present Perfect Continuous", "Your English has improved so much!", "Thanks! I {have been|practicing|with|a tutor}.", "practice", "Действие длится до настоящего — Present Perfect Continuous: have been practicing. После have been нужна форма -ing, а не practice."],
  ["Where в определительном придаточном", "Do you know a good place to study off campus?", "There's a café {where|you|can|work} quietly.", "which", "Место, где что-то происходит, — where: a café where you can work. Which требует пропуска в придаточном (a café which you like), а здесь его нет."],
  ["Косвенный вопрос: asked if", "What did the advisor want to know?", "She {asked|if|I|had|chosen} my courses.", "did", "В косвенном вопросе после if прямой порядок слов: if I had chosen. Did не сочетается с причастием chosen."],
  ["Much + сравнительная степень", "Is the new dorm far from campus?", "No, it's {much|closer|than|the old one}.", "very", "Сравнительную степень усиливает much: much closer. Very перед сравнительной степенью не ставится (very close, но much closer)."],
  ["Spend time + -ing", "How do you usually spend your weekends?", "I {spend|most of my time|hiking} with friends.", "to hike", "После spend time используется форма -ing: spend most of my time hiking. Инфинитив to hike в этой конструкции неверен."],
  ["Пассив с модальным глаголом", "Can I use my phone during the exam?", "No, phones {must|be|turned off|before} the exam starts.", "turn off", "Пассив с модальным глаголом: must be + третья форма (must be turned off). Must be turn off неверно."],
  ["Второй тип условных в вопросе", "I'm thinking about studying abroad next year.", "Where {would|you|go} if you could choose any country?", "will", "Нереальное условие (if you could choose) требует would в главной части: Where would you go? Will не сочетается с could в условии."],
  ["Will be able to", "Will you finish the report by Friday?", "I'm not sure I {will|be|able|to} finish it.", "can", "У can нет формы будущего времени, поэтому will be able to. Will can неверно."],
  ["So that + can", "Why do you always sit in the front row?", "I sit there {so that|I|can|hear} the professor.", "for", "Цель с подлежащим и модальным глаголом — so that I can hear. For перед придаточным с подлежащим не ставится."],
];
const C = [
  ["Инверсия: Not since", "Has the library ever been this crowded before?", "Not since {the new building|opened|has|it|been|so busy}.", "did", "После Not since … в начале главная часть идёт с инверсией: has it been so busy. Did не сочетается с причастием been."],
  ["Пассивный перфектный причастный оборот", "Why didn't you wait for the bus?", "{Having been|told|about|the delay}, we {decided|to walk}.", "Have been", "Предшествующее пассивное действие — Having been + третья форма: Having been told about the delay. Have been не может начинать причастный оборот."],
  ["It's no use + -ing", "Should I call the registration office again?", "It's {no|use|calling|them|again} before nine.", "call", "Устойчивая конструкция It's no use + -ing: It's no use calling them. Начальная форма call после no use невозможна."],
  ["If only + Past Perfect", "We missed the deadline by just one day.", "If only {we|had|started|the project|earlier}.", "have", "Сожаление о прошлом — If only + Past Perfect: If only we had started. Have started — настоящее время, оно не выражает нереальное прошлое."],
  ["Расщеплённое предложение It was … that", "When did you finally decide on your major?", "It was {during|my first year|that|I|made up|my mind}.", "which", "Выделение обстоятельства: It was during my first year that I made up my mind. Which в расщеплённом предложении после обстоятельства не употребляется."],
  ["Be bound to", "Do you think the professor will notice the mistake?", "She {is|bound|to|notice|it} eventually.", "noticing", "Be bound to + инфинитив = «непременно, обязательно»: She is bound to notice it. Форма noticing после to неверна."],
  ["Not to mention", "Why did you leave the restaurant so quickly?", "It was very loud, {not|to|mention|how slow|the service was}.", "mentioning", "Устойчивое выражение not to mention = «не говоря уже о». После to нужна начальная форма mention, а не mentioning."],
  ["Be due to + инфинитив", "When does the new science library open?", "It {is|due|to|open|in|the spring}.", "opening", "Be due to + инфинитив = «по плану должен»: It is due to open in the spring. Форма opening после due to в этом значении неверна."],
  ["The fact that", "Why is that statistics course always full?", "The fact {that|it|counts|toward|two majors} makes it popular.", "what", "The fact that + придаточное: The fact that it counts toward two majors…. What после the fact не употребляется."],
  ["Инверсия: In no way", "Was the delay the students' fault?", "In no way {were|the students|responsible|for|the delay}.", "was", "После In no way в начале — инверсия: were the students responsible. Students — множественное число, поэтому were, а не was."],
];
const chunkify = tpl => { const parts = [], slots = []; for (const s of tpl.split(/(\{[^}]*\})/).filter(Boolean)) { if (s.startsWith('{')) for (const c of s.slice(1, -1).split('|')) { parts.push(null); slots.push(c); } else { const t = s.trim(); if (t) parts.push(t); } } return { parts, slots }; };
const sent = (parts, slots) => { let i = 0; return parts.map(p => p === null ? slots[i++] : p).join(' ').replace(/\s+([.?!,;])/g, '$1'); };
const out = [];
for (const [lvl, list] of [['A', A], ['B', B], ['C', C]]) list.forEach(([focus, a, tpl, extra, ex], i) => {
  const { parts, slots } = chunkify(tpl); out.push({ id: `W-BAS-${lvl}-${START[lvl] + i}`, level: lvl, focus, a, parts, slots, extra, ex });
});
const ids = new Set(out.map(x => x.id));
const file = new URL('../writing/bas.json', import.meta.url);
const existing = JSON.parse(readFileSync(file)).filter(x => !ids.has(x.id));
const norm = x => sent(x.parts, x.slots).toLowerCase();
const oldS = new Set(existing.map(norm)), oldA = new Set(existing.map(x => x.a));
for (const it of out) { if (oldA.has(it.a)) console.log('DUPLICATE speaker line:', it.id, it.a); if (oldS.has(norm(it))) console.log('DUPLICATE sentence:', it.id); if (it.slots.includes(it.extra)) console.log('EXTRA = SLOT:', it.id); }
writeFileSync(file, JSON.stringify(existing.concat(out), null, 1));
for (const it of out) {
  console.log(`\n${it.id} [${it.slots.length}] ${sent(it.parts, it.slots)}   (trap: ${it.extra})`);
  for (let i = 0; i < it.slots.length - 1; i++) { const s = it.slots.slice(); [s[i], s[i + 1]] = [s[i + 1], s[i]]; console.log('   swap', i, '→', sent(it.parts, s)); }
  for (let i = 0; i < it.slots.length; i++) { const s = it.slots.slice(); s[i] = it.extra; console.log('   trap', i, '→', sent(it.parts, s)); }
}
