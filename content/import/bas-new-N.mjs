// Build a Sentence — 30 items: A-147…156, B-149…158, C-147…156. Idempotent (replaces these ids): node content/import/bas-new-N.mjs
// Entry: [focus, speaker line (campus dialogue), template, extra chunk (trap), Russian explanation]. {a|b|c} = consecutive slots; text outside braces is pre-filled.
import { readFileSync, writeFileSync } from 'node:fs';
const START = { A: 147, B: 149, C: 147 };
const A = [
  ["Вопрос к подлежащему с who", "Somebody always leaves the lights on in the lab.", "Who {turns|them|off} at night?", "turn", "Who — подлежащее в третьем лице единственного числа, поэтому turns. Форма turn без -s не согласуется с who."],
  ["Present Continuous: сейчас", "Can you help me carry this box?", "Sorry, I {am|talking|on|the phone} right now.", "talk", "Действие в момент речи — Present Continuous: I am talking. Am talk неверно."],
  ["Неправильный глагол в Past Simple", "Where's your umbrella? It's raining.", "I {left|it|at|home} this morning.", "leaved", "Leave — неправильный глагол: leave – left – left. Формы leaved не существует."],
  ["As … as", "Is your new phone very big?", "It's {as|big|as} my old one.", "than", "Сравнение равенства — as big as. Than используется только со сравнительной степенью (bigger than)."],
  ["Must not для запрета", "Can I eat my lunch in the computer lab?", "No, you {must|not|eat} in here.", "to", "После must глагол без to: you must not eat. Must to eat неверно."],
  ["Вопрос What … for", "I need to go to the post office today.", "What {do|you|need} it for?", "does", "С подлежащим you вспомогательный глагол do: What do you need it for? Does — только для he, she, it."],
  ["Притяжательное местоимение yours", "Is this your scarf on the chair?", "No, I think {it|is|yours}.", "your", "Без существительного после местоимения нужна форма yours: it is yours. Your требует существительного (your scarf)."],
  ["Present Simple для расписания", "How often does the campus shuttle come?", "It {comes|every|fifteen|minutes}.", "come", "Подлежащее it — третье лицо, поэтому comes. Форма come без -s неверна."],
  ["Going to для планов", "Why are you buying so much food?", "We {are|going|to|have} a party tonight.", "will", "Заранее запланированное действие — be going to: We are going to have a party. Will не сочетается с going to."],
  ["Вежливая просьба с Could", "I didn't hear the homework assignment.", "Could {you|repeat|it} for me?", "repeating", "После could глагол стоит в начальной форме: Could you repeat it? Форма repeating неверна."],
];
const B = [
  ["Косвенный вопрос с when", "The registration deadline is coming soon.", "Do you know {when|the office|closes|today}?", "does", "В косвенном вопросе прямой порядок слов и без вспомогательного глагола: when the office closes today. Does здесь лишний."],
  ["Определительное придаточное без who", "Who told you about the scholarship?", "The woman {I|spoke|to|at the fair}.", "her", "В придаточном объект уже выражен самим словом woman: the woman I spoke to. Добавленное her повторяет его — так нельзя."],
  ["Make + объект + инфинитив без to", "Why did you rewrite your whole essay?", "My teacher {made|me|change|the conclusion}.", "to change", "После make + объект инфинитив без to: made me change. Made me to change неверно."],
  ["Let + объект + инфинитив без to", "Can students use the staff kitchen?", "The manager {lets|us|use|the microwave}.", "to use", "После let + объект инфинитив без to: lets us use. Lets us to use неверно."],
  ["Remember + -ing (о прошлом)", "Did you lock the door when you left?", "Yes, I {remember|locking|it} this morning.", "lock", "Помнить, что уже сделал, — remember + -ing: I remember locking it. Начальная форма lock после remember невозможна."],
  ["In case + настоящее время", "Why are you taking two pens to the exam?", "I'm taking an extra one {in case|the first one|runs|out}.", "will run", "После in case будущее выражается настоящим временем: in case the first one runs out. Will run после in case неверно."],
  ["Пассив в Present Continuous", "Why is the main entrance closed?", "It {is|being|repaired|this week}.", "been", "Действие в процессе в пассиве — is being repaired. Is been repaired неверно."],
  ["Косвенный вопрос с if", "Is the library open on Sunday?", "I'm not sure {if|it|is|open} on weekends.", "does", "После if в косвенном вопросе прямой порядок слов: if it is open. Does не сочетается с is open."],
  ["Too many + исчисляемое", "Why didn't you finish the reading?", "There {were|too many|pages|to read} in one night.", "too much", "Pages — исчисляемое во множественном числе: too many pages. Too much используется с неисчисляемыми."],
  ["Worth + -ing", "Should I visit the new exhibit at the campus museum?", "Yes, it's {worth|visiting|at least once}.", "to visit", "Worth требует формы -ing: worth visiting. Worth to visit неверно."],
];
const C = [
  ["Инверсия: Never again", "Will you take an 8 a.m. class next semester?", "Never again {will|I|sign up|for|a class} that early.", "signed up", "После Never again в начале — инверсия: will I sign up. После will глагол в начальной форме, поэтому signed up неверно."],
  ["Сокращённое придаточное с третьей формой", "Which essays will the committee read?", "Only essays {submitted|before|the deadline|will be|considered}.", "were submitted", "Essays submitted before the deadline = essays that were submitted…. Полная форма were submitted без that даёт два сказуемых в одном предложении."],
  ["Whoever", "Who gets the last ticket to the concert?", "{Whoever|arrives} first {will|get|the ticket}.", "Who", "«Тот, кто» в роли подлежащего — whoever: Whoever arrives first will get…. Who в утвердительном предложении так не употребляется."],
  ["Could have + третья форма", "I didn't know the library had extended its hours.", "You {could|have|found out|from|the website}.", "can", "Упущенная возможность в прошлом — could have + третья форма: You could have found out. Can have found out неверно."],
  ["Albeit", "Did the board accept the proposal?", "Yes, it was approved, {albeit|with|some|reluctance|from two members}.", "despite", "Albeit = «хотя и», присоединяет уточнение: albeit with some reluctance. Despite не сочетается с предлогом with."],
  ["Once + третья форма", "When should I submit the registration form?", "Once {signed|by|your advisor}, the form {can|be|submitted} online.", "signing", "Сокращённое придаточное в пассиве: Once signed by your advisor (= once it has been signed). Форма signing даёт активный смысл и неверна."],
  ["Условие с Were it not for", "Would the club survive without its sponsor?", "{Were|it|not|for} the sponsor, the club {would|have to|close}.", "Was", "Условие без if с инверсией: Were it not for … (= If it were not for …). В этой конструкции используется только were, а не was."],
  ["Neither … nor", "Did anyone know about the room change?", "Neither the professor {nor|her assistant|was|aware|of} the change.", "or", "Neither сочетается с nor: neither the professor nor her assistant. Or используется в паре с either."],
  ["Перфектный герундий", "Did the student admit his mistake?", "No, he {denied|having|cheated|on|the exam}.", "to have", "После deny используется герундий; о предшествующем действии — having cheated. Denied to have cheated неверно."],
  ["Rather than", "Should we email the professor about the grade?", "{Rather|than|email|her|again}, let's go to her office hours.", "emailed", "Rather than + начальная форма глагола: Rather than email her again…. Форма emailed здесь неверна."],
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
