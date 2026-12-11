// Build a Sentence — 30 items: A-177…186, B-179…188, C-177…186. Idempotent (replaces these ids): node content/import/bas-new-Q.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 177, B: 179, C: 177 };
const A = [
  ["Вопрос с Which", "We have both tea and coffee.", "Which {do|you|prefer}?", "does", "С подлежащим you вспомогательный глагол do: Which do you prefer? Does — только для he, she, it."],
  ["Отрицание в Past Simple", "Did you go to the party on Saturday?", "No, I {didn't|go|because|I was} sick.", "went", "После didn't глагол стоит в начальной форме: I didn't go. Went после didn't неверно."],
  ["Any в отрицании", "Can I borrow some paper for my notes?", "Sorry, I {don't|have|any|paper} left.", "some", "В отрицательном предложении используется any: I don't have any paper. Some обычно ставят в утвердительных предложениях."],
  ["Present Continuous: сейчас", "Do you want to walk to the café?", "Not now. It {is|raining|hard} outside.", "rains", "Действие происходит в момент речи — Present Continuous: It is raining. Rains — Present Simple и не сочетается с is."],
  ["Too + прилагательное", "Why didn't you buy that jacket?", "It was {too|expensive|for|me}.", "enough", "«Слишком дорогой для меня» — too expensive for me. Enough ставится после прилагательного и с for me даёт другой смысл."],
  ["Объектное местоимение them", "Where are my headphones?", "I {put|them|on|your desk}.", "they", "После глагола нужно объектное местоимение: I put them on your desk. They — форма подлежащего."],
  ["Вопрос с Will", "I'm going to the post office now.", "Will {you|be|back} before lunch?", "are", "После will глагол стоит в начальной форме: Will you be back? Are после will неверно."],
  ["Belong to", "Whose laptop is this on the table?", "It {belongs|to|my roommate}.", "for", "Глагол belong требует предлога to: belongs to my roommate. Belongs for неверно."],
  ["Вопрос What … mean", "The teacher wrote ASAP on my essay.", "What {does|ASAP|mean}?", "means", "В вопросе с does глагол стоит в начальной форме: What does ASAP mean? Окончание -s уже выражено в does."],
  ["Предлог in the evening", "When do you usually go to the gym?", "I usually go {in|the|evening}.", "at", "С частями дня — in the morning / in the evening. At используется с at night и с точным временем."],
];
const B = [
  ["Косвенный вопрос с Do you happen to know", "I need to return this library book.", "Do you happen to know {where|the return box|is}?", "does", "В косвенном вопросе прямой порядок слов: where the return box is. Does здесь лишний."],
  ["Нулевой тип условных", "What happens if you miss the campus shuttle?", "If you {miss|the shuttle}, you {have to|walk} to campus.", "will miss", "Общее правило — нулевой тип: If you miss…, you have to…. Will miss после if неверно."],
  ["Превосходная степень + Present Perfect с ever", "How was the jazz concert last night?", "It was {the best|concert|I've|ever|been to}.", "went", "После превосходной степени — Present Perfect с ever: the best concert I've ever been to. Went после I've неверно."],
  ["Пассив в Present Simple", "How are the exam results announced?", "They {are|posted|on|the department website}.", "post", "Результаты публикуют — пассив: are posted. Are post неверно."],
  ["Finish + -ing", "Can you come to the café with us now?", "Sorry, I haven't {finished|writing|my essay} yet.", "to write", "После finish используется форма -ing: finished writing. Finished to write неверно."],
  ["Should для совета", "I have a terrible headache.", "You {should|take|a break} from the screen.", "to take", "После should глагол без to: You should take a break. Should to take неверно."],
  ["Косвенный вопрос: wanted to know", "What did the interviewer ask you?", "She {wanted|to know|why|I|had chosen} this university.", "did", "В косвенном вопросе прямой порядок слов: why I had chosen. Did не сочетается с had chosen."],
  ["Less … than", "Is your new phone plan cheaper?", "Yes, it's {less|expensive|than|my old one}.", "fewer", "С прилагательным — less expensive than. Fewer используется только с исчисляемыми существительными (fewer calls)."],
  ["Пассив в Present Perfect", "Why is the lecture hall empty this morning?", "The lecture {has|been|canceled|because of} the snow.", "is", "Пассив в Present Perfect — has been canceled. Is been canceled неверно."],
  ["Must have + третья форма", "My umbrella isn't where I left it.", "Someone {must|have|taken|it} by mistake.", "has", "Уверенное предположение о прошлом — must have + третья форма: must have taken. После модального must нельзя ставить has."],
];
const C = [
  ["Инверсия: Never before had", "Had you ever seen such a big audience at a debate?", "No. Never before {had|so many|students|attended|a debate} here.", "did", "После Never before в начале — инверсия: had so many students attended. Did не сочетается с причастием attended."],
  ["Самостоятельный причастный оборот", "Did the outdoor graduation ceremony go ahead?", "{The weather|being|so bad}, the ceremony {was|moved|indoors}.", "been", "Самостоятельный оборот с причастием: The weather being so bad, … (= Because the weather was so bad). Форма been без having не может образовать такой оборот."],
  ["Demand that + сослагательное", "Why were students protesting outside the office?", "They {demanded|that|the fee|be|reduced}.", "to be", "После demand that — сослагательное наклонение: that the fee be reduced. To be после подлежащего the fee неверно."],
  ["Безличный пассив: It has been suggested that", "Has anyone proposed changing the library hours?", "Yes. It {has|been|suggested|that|the library} open earlier.", "is", "Безличный пассив в Present Perfect — It has been suggested that…. Is не сочетается ни с been, ни с has."],
  ["All I did was + инфинитив", "Why is the professor annoyed with you?", "All {I|did|was|ask a question|about} the deadline.", "asked", "В конструкции All I did was … после was идёт инфинитив без to: was ask. Форма asked здесь неверна."],
  ["Инверсия: Had I known", "Did you know the exam had been moved?", "No. {Had|I|known} earlier, I {would have|prepared|differently}.", "If", "Условие третьего типа без if: Had I known earlier = If I had known earlier. Если поставить If, пропадёт had, и форма known останется без вспомогательного глагола."],
  ["By which time", "When will the new library open?", "In May, {by which|time|most students|will have|left} for the summer.", "when", "By which time = «к тому времени». When не сочетается с time в этой конструкции."],
  ["Future Perfect", "Will the renovation be done by September?", "Yes, the builders {will|have|finished|by|the end of August}.", "has", "Действие завершится к моменту в будущем — Future Perfect: will have finished. После will нельзя ставить has."],
  ["Прилагательное + as + it may seem", "Does the old paper-based method really work better?", "Yes. {Strange|as|it|may|seem}, students remember more that way.", "so", "Уступительная конструкция Strange as it may seem = «как ни странно». So в этой конструкции не употребляется."],
  ["However much", "Should I buy the most expensive laptop?", "{However|much|it|costs}, make sure {it|has|a good battery}.", "Whatever", "«Сколько бы ни стоил» — However much it costs. Whatever не сочетается с much."],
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
