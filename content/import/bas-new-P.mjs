// Build a Sentence — 30 items: A-167…176, B-169…178, C-167…176. Idempotent (replaces these ids): node content/import/bas-new-P.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 167, B: 169, C: 167 };
const A = [
  ["Вопрос к дополнению с Who", "I had lunch with someone famous today!", "Really? Who {did|you|meet}?", "met", "Who здесь дополнение, поэтому нужен did, а после него начальная форма: Who did you meet? Met после did неверно."],
  ["Вопрос в Present Continuous с предлогом", "You look really busy right now.", "What {are|you|working|on}?", "do", "Действие сейчас — Present Continuous: What are you working on? Do не сочетается с формой working."],
  ["There were + множественное", "Was the concert last night crowded?", "Yes, {there|were|so many|people} in the hall.", "was", "People — множественное число, поэтому there were. There was используется с единственным числом."],
  ["Наречие always после be", "Why do you always wait for Tom?", "He is {always|late|for|class}.", "ever", "Always стоит после глагола be: He is always late. Ever в утвердительном предложении так не употребляется."],
  ["Вопрос с can и where", "I need to buy a notebook before class.", "Where {can|I|buy|one} on campus?", "to buy", "После can глагол без to: Where can I buy one? Can I to buy неверно."],
  ["Повелительное наклонение: указание дороги", "How do I get to the library from here?", "Go straight and {turn|left|at|the café}.", "turning", "В указаниях — повелительное наклонение: turn left. Форма turning после and в этой фразе неверна."],
  ["Was born", "Where did you grow up?", "I {was|born|in|a small town} near the sea.", "were", "С подлежащим I в прошедшем времени — was: I was born. Were используется с you, we, they."],
  ["Want + to-инфинитив", "Do you have any plans for the summer?", "I {want|to|learn|to drive}.", "learning", "После want нужен инфинитив с to: I want to learn. Форма learning после to неверна."],
  ["A few + исчисляемое", "Do you have any friends in this class?", "Yes, I {know|a few|people} here.", "a little", "People — исчисляемое существительное, поэтому a few people. A little используется с неисчисляемыми."],
  ["Present Perfect: результат сейчас", "Why are you looking under the desk?", "I {have|lost|my keys}.", "lose", "Результат важен сейчас — Present Perfect: I have lost my keys. После have нужна третья форма lost, а не lose."],
];
const B = [
  ["Косвенный вопрос с how many", "The seminar room looks very small.", "Do you know {how many|students|the room|holds}?", "does", "В косвенном вопросе прямой порядок слов и без вспомогательного глагола: how many students the room holds. Does здесь лишний."],
  ["That в роли подлежащего придаточного", "Which bus goes to the airport?", "Take the one {that|leaves|from|Gate 3}.", "who", "О предмете (автобусе) — that или which: the one that leaves. Who используется только для людей."],
  ["Вопрос в Present Perfect с How long", "I've lived in this dorm for two years.", "Really? How long {has|your roommate|lived|here}?", "did", "Период до настоящего момента — Present Perfect: How long has your roommate lived here? Did не сочетается с причастием lived."],
  ["Be used to + -ing", "Do the early morning classes bother you?", "Not really. I {am|used|to|getting up} early.", "get up", "Be used to (= привык) требует формы -ing: I am used to getting up early. Am used to get up неверно."],
  ["Пассив в Present Perfect с by", "Has your essay been graded yet?", "Yes, it {has|been|graded|by|the teaching assistant}.", "was", "Пассив в Present Perfect — has been graded. Was been graded неверно."],
  ["Второй тип условных", "Will you buy a car this year?", "No, but I {would|buy|one|if I had} more money.", "will", "Нереальное условие в настоящем: would buy one if I had more money. Will не сочетается с had в придаточном."],
  ["Tired of + -ing", "You look really frustrated.", "I'm {tired|of|waiting|for} the bus.", "wait", "После предлога of нужна форма -ing: tired of waiting. Начальная форма wait после предлога невозможна."],
  ["So + прилагательное + that", "Why didn't you go running this morning?", "It was {so|hot|that|I stayed} inside.", "such", "Перед прилагательным без существительного — so: so hot that…. Such ставится перед существительным (such a hot day)."],
  ["Might для предположения", "Is Dr. Lee in her office now?", "She {might|be|in|the lab} right now.", "to be", "После might глагол без to: She might be in the lab. Might to be неверно."],
  ["Косвенная речь с said", "Is Anna coming to the party tonight?", "She {said|she|would|come} later.", "told", "Told требует объекта: told me (that)…. Без объекта нужно said: She said she would come later."],
];
const C = [
  ["Инверсия: Only later", "Did the team notice the error right away?", "No. Only later {did|they|realize|how serious|the error|was}.", "realized", "После Only later в начале — инверсия с did: did they realize. Внутри косвенного вопроса порядок прямой: how serious the error was. После did нужна начальная форма, поэтому realized неверно."],
  ["Псевдорасщеплённое предложение What … was", "How did you find the conference?", "What {surprised|me|most|was|how few students} attended.", "were", "Придаточное What surprised me most — подлежащее в единственном числе, поэтому was. Were не согласуется с ним."],
  ["Причастный оборот с Being", "Why did Dr. Ross lead the session?", "{Being|the only|expert|on the topic}, she {was|asked|to chair} it.", "Been", "Причина в причастном обороте — Being + существительное: Being the only expert…. Been без having не может начинать оборот."],
  ["Suggest that + сослагательное", "What did your advisor recommend?", "She {suggested|that|I|take|a lighter course load}.", "to take", "После suggest that — придаточное с глаголом в начальной форме: that I take. To take после подлежащего I неверно."],
  ["Инверсия: Little did", "Did you know the lecture would be filmed?", "Little {did|I|know|that|it} would be broadcast online.", "knew", "После Little в начале (= совсем не) — инверсия с did: did I know. Knew после did неверно."],
  ["Смешанное условное", "Do you understand the statistics in this paper?", "Not really. If I {had|taken|the course}, I {would|understand|it} now.", "will", "Прошлое условие с результатом в настоящем: If I had taken…, I would understand it now. Will не сочетается с had taken."],
  ["Whose в определительном придаточном", "Who is giving tomorrow's keynote speech?", "A biologist {whose|research|on bees|has won|several awards}.", "who's", "Принадлежность — whose + существительное: whose research. Who's = who is/has и с research не сочетается."],
  ["Have no choice but to", "What did you do when the train was canceled?", "We {had|no choice|but|to wait|for the next one}.", "than", "Устойчивое выражение have no choice but to = «не оставалось ничего, кроме как». Than в этой конструкции не употребляется."],
  ["Пассивный инфинитив после be expected", "When will we know the research results?", "They {are|expected|to be|published|next month}.", "being", "После be expected — инфинитив, в пассиве to be published. Being после expected неверно."],
  ["Инверсия: Gone are the days", "Do students still wait in line to register for classes?", "No. Gone {are|the days|when|students|waited} in long lines.", "is", "Инверсия с вынесенным вперёд Gone: Gone are the days. Days — множественное число, поэтому are, а не is."],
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
