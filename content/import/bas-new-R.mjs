// Build a Sentence — 30 items: A-187…196, B-189…198, C-187…196. Idempotent (replaces these ids): node content/import/bas-new-R.mjs
// Modelled on the Official Guide (ch. 4 examples, Practice Tests 1–2): about half the answers are questions; level C = long conversational
// sentences (embedded questions, relative clauses, Present Perfect) rather than literary inversion.
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 187, B: 189, C: 187 };
const A = [
  ["Вопрос What + do + need", "I'm going to the bookstore after lunch.", "What {do|you|need|to buy}?", "does", "С подлежащим you нужен do: What do you need to buy? Does — только для he, she, it."],
  ["Вопрос How did it go", "I just finished my first chemistry lab.", "How {did|it|go}?", "went", "После did глагол стоит в начальной форме: How did it go? Went после did неверно."],
  ["Вопрос с Should", "The bus to campus is late again.", "Should {we|take|a taxi} instead?", "taking", "После should глагол в начальной форме: Should we take a taxi? Форма taking после should неверна."],
  ["Вопрос When + do + they", "I'm joining the photography club this year.", "When {do|they|meet}?", "meets", "В вопросе с do глагол без окончания: When do they meet? Окончание -s после do не ставится."],
  ["Притяжательное местоимение mine", "Do you have a pen I can borrow?", "Sure, {you|can|use|mine}.", "my", "Без существительного после местоимения нужна форма mine: you can use mine. My требует существительного (my pen)."],
  ["Present Simple, 3-е лицо", "Can we study at the library on Saturday?", "Yes, but {it|closes|early} on weekends.", "close", "Подлежащее it — третье лицо единственного числа, поэтому closes. Форма close без -s неверна."],
  ["Вопрос с глаголом be", "I need to talk to Professor Diaz.", "Is {she|in|her office} today?", "Does", "Вопрос о местонахождении строится с глаголом be: Is she in her office? Does без смыслового глагола невозможен."],
  ["Want + to-инфинитив в вопросе", "My phone battery is almost dead.", "Do {you|want|to use} my charger?", "using", "После want нужен инфинитив с to: Do you want to use my charger? Форма using после want неверна."],
  ["Ask somebody for something", "This math problem is really hard.", "Let's {ask|the teacher|for|help}.", "to", "Ask somebody for help — попросить кого-то о помощи: ask the teacher for help. Предлог to после ask перед человеком не ставится."],
  ["Past Simple", "What did you do last weekend?", "I {visited|my cousin|in|the city}.", "visiting", "О законченном действии в прошлом — Past Simple: I visited my cousin. Форма visiting без вспомогательного глагола не может быть сказуемым."],
];
const B = [
  ["Вопрос Which + существительное", "I'm thinking about joining the campus orchestra.", "{Which|instrument|do|you|play}?", "plays", "В вопросе с do глагол без окончания: Which instrument do you play? Plays после do неверно."],
  ["Косвенный вопрос с Past Perfect", "The seminar room was locked this morning.", "Do you know {why|nobody|had|unlocked|it}?", "did", "В косвенном вопросе прямой порядок слов: why nobody had unlocked it. Did не сочетается с had unlocked."],
  ["Present Perfect с yet в вопросе", "The professor posted the reading list this morning.", "{Have|you|looked at|it} yet?", "Did", "С yet в вопросе — Present Perfect: Have you looked at it yet? После Did нужна начальная форма look, а не looked."],
  ["Are there any + придаточное без that", "I'm going to the career fair on Friday.", "Are there any {companies|you're|hoping|to talk to}?", "your", "Придаточное companies (that) you're hoping to talk to: you're = you are. Your — притяжательное местоимение и не может быть подлежащим."],
  ["Вопрос с предлогом в конце", "I can't decide which elective to take.", "What {are|you|most interested|in}?", "do", "Прилагательное interested употребляется с be: What are you most interested in? Do не сочетается с interested."],
  ["Условие с get + объект + причастие", "Are you coming to the movie night on Saturday?", "I might {if|I|get|my shift|covered}.", "cover", "Кто-то другой подменит меня — get + объект + третья форма: get my shift covered. Начальная форма cover в этой конструкции неверна."],
  ["Определительное придаточное с who", "Do you know anyone who can fix bikes?", "My roommate {is|the one|who|repaired|mine} last month.", "which", "О человеке — who: the one who repaired mine. Which используется для предметов."],
  ["Вопрос What time + наречие частоты", "I've started going to the campus gym.", "What time {do|you|usually|go}?", "goes", "Наречие usually стоит между подлежащим и смысловым глаголом: What time do you usually go? Goes после do неверно."],
  ["Косвенный вопрос с whether", "Is the final exam open-book?", "I'm not sure {whether|we|can|bring|our notes}.", "are", "После whether — прямой порядок слов: whether we can bring our notes. Are не сочетается с can bring ни в одной позиции."],
  ["Present Perfect Continuous в вопросе", "I'm so tired of this group project.", "How long {have|you|been|working|on it}?", "did", "Действие длится до настоящего момента — Present Perfect Continuous: How long have you been working on it? Did не сочетается с been."],
];
const C = [
  ["Вопрос с определительным придаточным", "I'm planning to apply for the summer research program.", "Have you {found|a professor|who|is willing|to supervise|your project}?", "whose", "Нужен руководитель, который готов взяться за проект: a professor who is willing to supervise. Whose требует существительного после себя (whose project)."],
  ["Косвенный вопрос с модальным перфектом", "Our lab results don't match anyone else's.", "Do you have any idea {what|could|have|caused|the difference}?", "did", "В косвенном вопросе what — подлежащее, порядок прямой: what could have caused the difference. Did не сочетается с could have caused."],
  ["Is there anyone who + Present Perfect", "I'm writing my thesis on urban gardens.", "Is there {anyone|in your department|who|has|studied} that topic?", "which", "О человеке — who: anyone who has studied that topic. Which используется для предметов, а не для людей."],
  ["Косвенный вопрос с предлогом в конце", "My advisor wants to see me tomorrow.", "Do you know {what|she|wants|to|talk about}?", "does", "В косвенном вопросе прямой порядок слов и без вспомогательного глагола: what she wants to talk about. Does здесь лишний."],
  ["Придаточное с who + so that", "How are you preparing for the speaking test?", "I'm practicing {with|a tutor|who|records|our sessions|so that I can} review them later.", "which", "О человеке — who: a tutor who records our sessions. So that I can вводит цель. Which используется для предметов."],
  ["Пассив в Present Perfect в вопросе", "The new dormitory rules start next week.", "Have {the students|been|told|about|the changes} yet?", "being", "Пассив в Present Perfect — have been told. Being не сочетается с have."],
  ["Псевдорасщеплённое предложение + косвенный вопрос", "The library might extend its hours during exams.", "What I want to know is {whether|it|will|stay|open|on weekends}.", "is", "После What I want to know is — косвенный вопрос с прямым порядком слов: whether it will stay open. Is не сочетается с will stay ни в одной позиции."],
  ["Определительное придаточное без that", "Did the professor explain why the exam was moved?", "She just said that {the room|we|had|booked|was no longer available}.", "it", "Придаточное the room (that) we had booked уже содержит дополнение — само слово room. Лишнее it повторяет его, так в английском нельзя."],
  ["Is there anything + объект + to-инфинитив", "I'm going to the hardware store later.", "Is there {anything|you|need|me|to pick up} while I'm there?", "for", "Конструкция need + объект + to-инфинитив: anything you need me to pick up. For перед инфинитивом в этой конструкции не ставится."],
  ["How would you feel about + -ing", "The weather looks terrible for our group meeting.", "How {would|you|feel|about|meeting} online instead?", "meet", "После предлога about нужна форма -ing: How would you feel about meeting online? Начальная форма meet после предлога невозможна."],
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
