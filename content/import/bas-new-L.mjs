// Build a Sentence — 30 items: A-127…136, B-129…138, C-127…136 (121–128 belong to mocks T4/T5). Idempotent (replaces these ids): node content/import/bas-new-L.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 127, B: 129, C: 127 };
const A = [
  ["Вопрос с where в Present Continuous", "I can't find Jake anywhere.", "Where {is|he|going} now?", "does", "Действие сейчас — Present Continuous: Where is he going? Does не сочетается с формой going."],
  ["Просьба с Can you", "My hands are full with these books.", "Can {you|open|the door} for me?", "opening", "После модального can глагол стоит в начальной форме: Can you open the door? Форма opening после can неверна."],
  ["Сравнительная степень с -er than", "Should we take the bus or walk to the station?", "The bus is {faster|than|walking}.", "fastest", "Сравниваем два способа — сравнительная степень: faster than. Превосходная степень fastest не сочетается с than."],
  ["There is + единственное число", "Is there a printer on this floor?", "Yes, {there|is|one} next to the elevator.", "are", "One — единственное число, поэтому there is one. There are используется с множественным числом."],
  ["Отрицание в Past Simple", "Did you like the movie last night?", "No, I {didn't|enjoy|it} at all.", "enjoyed", "После didn't глагол стоит в начальной форме: I didn't enjoy it. Enjoyed после didn't — двойное прошедшее время."],
  ["Let's + инфинитив без to", "Should we take a taxi to the station?", "{Let's|walk|instead}; it's not far.", "to walk", "После Let's инфинитив без to: Let's walk instead. Let's to walk неверно."],
  ["Present Perfect с for", "You speak Spanish very well.", "Thanks! I {have|studied|it} for six years.", "studying", "Действие длится до настоящего момента — Present Perfect: I have studied it for six years. После have нужна третья форма, а не studying."],
  ["Would like + to-инфинитив", "What do you want to do after class?", "I'd {like|to|get|a coffee}.", "getting", "Would like требует инфинитива с to: I'd like to get a coffee. Форма getting после like to неверна."],
  ["Because of и because", "Why are you wearing a heavy jacket?", "{Because|it's|cold} outside.", "Because of", "Перед придаточным с подлежащим и сказуемым (it's cold) — because. Because of ставится только перед существительным: because of the cold."],
  ["Объектное местоимение her", "Do you know Professor Hill?", "Yes, I {met|her|at the orientation}.", "she", "После глагола нужно объектное местоимение: I met her. She — форма подлежащего."],
];
const B = [
  ["Косвенный вопрос с how much", "I want to buy a bus pass for the semester.", "Do you know {how much|a monthly pass|costs}?", "does", "В косвенном вопросе прямой порядок слов и без вспомогательного глагола: how much a monthly pass costs. Does здесь лишний."],
  ["Определительное придаточное с предлогом в конце", "Which room is the seminar in this week?", "It's the room {that|we|had|our first class} in.", "where", "Предлог in в конце уже указывает на место, поэтому нужно that: the room that we had our first class in. Where вместе с in — двойное указание места."],
  ["Too + прилагательное + for", "Can you carry this box up the stairs alone?", "No, it's {too|heavy|for|me} to lift.", "enough", "«Слишком тяжёлый для меня» — too heavy for me to lift. Enough ставится после прилагательного (heavy enough) и с for me to lift даёт обратный смысл."],
  ["Пассив в Past Simple", "Who wrote this report on campus housing?", "It {was|written|by|the research team}.", "wrote", "Отчёт написан командой — пассив: It was written by…. Форма wrote после was неверна."],
  ["Asked + объект + to-инфинитив", "What did the librarian want from your group?", "She {asked|us|to|keep|our voices} down.", "said", "Просьба в косвенной речи — asked us to keep. Said не берёт объект без предлога: said us неверно."],
  ["Future Continuous", "Can I call you tomorrow at ten?", "Sorry, I {will|be|taking|an exam} then.", "take", "Действие будет в процессе в определённый момент будущего — Future Continuous: will be taking. Will be take неверно."],
  ["Had to в прошедшем времени", "Why did you miss the party on Friday?", "I {had|to|finish|my lab report}.", "must", "Must не имеет формы прошедшего времени; необходимость в прошлом — had to. Must to finish неверно."],
  ["Косвенный вопрос с what", "The professor looked confused during the lecture.", "I wonder {what|she|was|thinking about}.", "did", "В косвенном вопросе прямой порядок слов: what she was thinking about. Did не сочетается с формой was thinking."],
  ["As soon as + настоящее время", "When will you send me the photos from the trip?", "I'll send them {as soon as|I|get|home}.", "will get", "После as soon as будущее выражается настоящим временем: as soon as I get home. Will get после as soon as неверно."],
  ["Not as … as", "Is the new gym better than the old one?", "Well, it's {not|as|big|as} the old one.", "than", "Сравнение равенства в отрицании — not as big as. Than используется со сравнительной степенью (bigger than), а не с as."],
];
const C = [
  ["Инверсия после nor", "Did Maria explain why she missed the meeting?", "No. She didn't come, {nor|did|she|send|an apology}.", "sent", "После nor в начале части — инверсия с did: nor did she send. После did глагол стоит в начальной форме, поэтому sent неверно."],
  ["Псевдорасщеплённое предложение What … did was", "How did you finally fix the bug in your code?", "What {I|did|was|rewrite|the whole function}.", "rewrote", "В конструкции What I did was … после was идёт инфинитив без to: was rewrite. Форма rewrote здесь неверна."],
  ["Инверсия: Not a single", "Did anyone ask questions after the guest talk?", "Not a single {question|did|the audience|ask|the speaker}.", "asked", "После отрицательного выражения Not a single question в начале — инверсия с did: did the audience ask. После did глагол стоит в начальной форме, поэтому asked неверно."],
  ["Needn't have + третья форма", "I stayed up all night to prepare, but the exam was moved.", "You {needn't|have|stayed|up|so late}.", "didn't need", "Сделал, но было не нужно — needn't have + третья форма: You needn't have stayed up. Didn't need без to не сочетается с have stayed."],
  ["Whereby", "How does the new grading system work?", "It's a system {whereby|students|can|resubmit|one assignment}.", "which", "Whereby = «посредством которого, при котором»: a system whereby students can resubmit. Which требует пропущенного элемента в придаточном, а здесь он полный."],
  ["So as not to", "Why did you leave the lecture before it ended?", "I {left|early|so as|not to|miss} the last bus.", "for", "Отрицательная цель — so as not to + инфинитив: so as not to miss. For перед глаголом в таком значении не употребляется."],
  ["Модальный перфект в пассиве", "Why is the lab door unlocked this morning?", "It {must|have been|left|open|by the cleaners}.", "had been", "Уверенное предположение о прошлом в пассиве — must have been left. После must идёт have, а не had."],
  ["On the grounds that", "Why was the club's funding proposal rejected?", "It was rejected {on|the grounds|that|it|was|too expensive}.", "because", "Книжная причина — on the grounds that + придаточное. Because не может заменить ни on, ни that в этой конструкции."],
  ["Not so … as to", "Was the final exam very difficult?", "It was not {so|difficult|as|to|discourage} anyone.", "that", "Not so + прилагательное + as to + инфинитив = «не настолько …, чтобы». That не сочетается с to discourage."],
  ["What we need is for + объект + to", "How can the club attract more members?", "What we {need|is|for|more students|to hear} about us.", "that", "Конструкция What we need is for + объект + to-инфинитив: for more students to hear. That с инфинитивом to hear не сочетается."],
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
