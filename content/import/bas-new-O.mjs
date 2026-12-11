// Build a Sentence — 30 items: A-157…166, B-159…168, C-157…166. Idempotent (replaces these ids): node content/import/bas-new-O.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 157, B: 159, C: 157 };
const A = [
  ["How much с неисчисляемым", "I'm making tea for everyone.", "How {much|sugar|do|you} want?", "many", "Sugar — неисчисляемое существительное: how much sugar. How many используют только с исчисляемыми."],
  ["Present Simple для привычки", "What time do you get up on weekdays?", "I usually {get up|at|seven} on weekdays.", "gets up", "С подлежащим I глагол в Present Simple без окончания: I usually get up. Gets up — форма для he, she, it."],
  ["Вопрос с When в Past Simple", "I finally got my exam results.", "{When|did|you|get} them?", "got", "После did глагол стоит в начальной форме: When did you get them? Got после did неверно."],
  ["Предлог on с этажом", "Where's the lost-and-found office?", "It's {on|the second|floor}.", "in", "С этажами используется предлог on: on the second floor. In the floor так не говорят."],
  ["Артикль an перед гласным звуком", "What do you need for the chemistry lab?", "I need {an|old|T-shirt} and gloves.", "a", "Old начинается с гласного звука, поэтому an old T-shirt. A ставится перед согласным звуком."],
  ["Can't для неумения", "Do you want to join the swimming club?", "No, I {can't|swim|very|well}.", "to swim", "После can't глагол без to: I can't swim. Can't to swim неверно."],
  ["Неправильный глагол give", "You look really happy today!", "{My|friend|gave|me} a concert ticket.", "gived", "Give — неправильный глагол: give – gave – given. Формы gived не существует."],
  ["Present Continuous в отрицании", "Are you coming to lunch with us?", "No, I {am|not|feeling|well} today.", "don't", "Отрицание в Present Continuous — am not + -ing: I am not feeling well. Don't не сочетается с формой feeling."],
  ["Don't forget + to-инфинитив", "I have an exam early tomorrow morning.", "{Don't|forget|to set|your alarm}.", "Not", "Отрицательный совет в повелительном наклонении — Don't + глагол: Don't forget. Одного Not перед глаголом недостаточно."],
  ["Better than", "How is your new laptop?", "It's much {better|than|my old one}.", "more good", "Good в сравнительной степени — better: much better than. Формы more good в английском нет."],
];
const B = [
  ["Косвенный вопрос с how far", "I want to walk to the stadium.", "Do you know {how far|it|is} from here?", "is it", "В косвенном вопросе прямой порядок слов: how far it is. Is it — порядок прямого вопроса."],
  ["Which для предметов", "Which book did you choose for your report?", "The one {which|the professor|recommended} in class.", "who", "О предмете — which (или that): the one which the professor recommended. Who используется для людей."],
  ["Past Perfect с by the time", "Did you catch the start of the meeting?", "No, the meeting {had|begun|by the time|I} arrived.", "has", "Действие завершилось раньше другого прошедшего — Past Perfect: had begun by the time I arrived. Has begun не сочетается с arrived."],
  ["Would you mind if + Past Simple", "It's really hot in this room.", "Would you mind {if|I|opened|the window}?", "to open", "Вежливая просьба разрешения: Would you mind if I opened…? После mind инфинитив to open не употребляется."],
  ["Пассив с get", "Why is your phone screen cracked?", "It {got|damaged|when|I} dropped it.", "gets", "О событии в прошлом — got damaged (пассив с get). Gets — настоящее время и не согласуется с dropped."],
  ["Prefer + -ing", "Do you like studying in the library?", "No, I {prefer|studying|at|home}.", "study", "После prefer в значении «предпочитать что-то делать» — форма -ing (или to-инфинитив): prefer studying. Начальная форма study неверна."],
  ["Условное 1-го типа с повелительным", "I'm going to the store after class.", "If {you|see|any|milk}, please buy some.", "will see", "В придаточном условия после if — настоящее время: If you see any milk. Will see после if неверно."],
  ["It's + прилагательное + to-инфинитив", "Is the online placement test hard?", "No, it's {easy|to|finish|in an hour}.", "finishing", "Конструкция it's easy to + инфинитив: easy to finish. Форма finishing после to неверна."],
  ["Should have + третья форма", "I failed the quiz because I didn't read the chapter.", "You {should|have|read|it} first.", "has", "Упрёк о прошлом — should have + третья форма: You should have read it. После модального глагола has не используется."],
  ["Told + объект + that", "What did your roommate say about the party?", "She {told|me|that|it|was} canceled.", "said", "Told требует объекта без предлога: told me that…. Said me неверно (только said to me)."],
];
const C = [
  ["Инверсия: Only if", "Can I get a refund if I drop the course?", "Only if {you|withdraw|within|the first week|will|you} get your money back.", "withdrew", "Only if + настоящее время в придаточном, а в главной части инверсия: will you get. Прошедшее withdrew не сочетается с will."],
  ["Not having + третья форма", "Why did you have trouble with the test?", "{Not|having|read the chapter}, I {couldn't|answer|the essay question}.", "Didn't", "Отрицательный перфектный причастный оборот: Not having read the chapter (= because I hadn't read it). Didn't с формой having не сочетается."],
  ["Supposing", "What if the guest speaker doesn't show up?", "{Supposing|the speaker|does not|come}, who {will|lead|the session}?", "Supposed", "Supposing = «предположим, что» вводит условие. Форма Supposed в этом значении не употребляется."],
  ["Инверсия: Should вместо if", "What should I do if my laptop breaks during the exam?", "{Should|your laptop|stop|working}, {raise|your hand|immediately}.", "If", "Условие без if: Should your laptop stop working = If your laptop stops working. Если поставить If, глагол stop останется без окончания -s."],
  ["Пассивный герундий", "Why didn't Tom enjoy the new seminar?", "He {disliked|being|asked|to speak|in front of} everyone.", "to be", "После dislike используется герундий, в пассиве — being asked. Disliked to be asked неверно."],
  ["Try as I might", "Did you solve the last puzzle in the competition?", "{Try|as|I|might}, I {couldn't|find|the answer}.", "Trying", "Устойчивая уступительная конструкция Try as I might = «как я ни старался». Форма Trying в ней не употребляется."],
  ["Judging by", "Is the new café on campus popular?", "{Judging|by|the long line}, it {must|be|very popular}.", "Judged", "Устойчивый оборот Judging by = «судя по». Judged by означает «оценённый кем-то» и здесь не подходит."],
  ["None of which", "Did you read the articles your advisor recommended?", "I found three, {none|of|which|were|useful}.", "them", "Относительное придаточное после запятой — none of which were useful. С them получится два предложения, соединённых только запятой, что неверно."],
  ["Прилагательное + as + подлежащее", "Did Maria stop studying when she got tired?", "No. {Tired|as|she|was}, she {kept|working}.", "Though", "Уступительная конструкция Tired as she was = «хотя она и устала». Though не ставится после прилагательного в этой конструкции."],
  ["Инверсия: Rarely", "Was the guest lecture well attended?", "Rarely {have|I|seen|such|a crowded} lecture hall.", "did", "После Rarely в начале — инверсия: have I seen. Did не сочетается с причастием seen."],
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
