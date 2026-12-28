// The filters must catch known mistakes: node content/quality/selftest.mjs (CI runs it)
import { riskCheck, fingerprint, loadBank } from './lib.mjs';
const bank = loadBank(); let bad = 0;
const t = (name, task, x, re) => { const b = { ...bank, [task]: [...bank[task], x] }; const r = riskCheck([{ task, x, isNew: true }], b).errors.map(e => e.join(': ')).join('\n'); const ok = re ? re.test(r) : !r; if (!ok) { bad++; console.log('✗', name, '→', r || 'nothing caught'); } else console.log('✓', name); };
const tail = ' People walked slowly along narrow muddy roads and carried heavy bags with food and water for many hours every single day of the year.';
const c = s => ({ id: 'R-CTW-A-999', text: s + tail });
t('Before that / Before this', 'ctw', c('The first paper money was used in China. Before that, people paid with coins.'), /that and this/);
t('this / that before a noun', 'ctw', c('Workers build cars on a line. In this method each worker does one task.'), /this\/that/);
t('two / ten', 'ctw', c('Turtles lay eggs in the sand. After two months, the young ones leave.'), /two and ten/);
t('clean text passes', 'ctw', c('Turtles lay eggs in the sand. After eight weeks, the young ones leave.'), null);
const q = { type: 'Factual', stem: 'What is true?', opts: ['aa', 'bb', 'cc', 'dd'], a: 0, ex: 'Последний вариант неверен по тексту.' };
t('explanation by option place', 'rdl', { id: 'R-RDL-A-999', doc: { kind: 'notice', head: 'X', paras: ['y'] }, qs: [q] }, /by its place/);
t('duplicate sentence', 'bas', { ...bank.bas[0], id: 'W-BAS-A-999' }, /same sentence/);
const x = structuredClone(bank.rdl[0]), h = fingerprint('rdl', x); x.qs[0].opts[0] += ' now';
import { topicPairs } from './lib.mjs';
const dup = topicPairs([{ id: 'a', t: 'Should cities make public buses free?' }, { id: 'b', t: 'Do you think public buses in cities should be free?' }], x => x.t, 0.4);
if (!dup.length) { bad++; console.log('✗ repeated topic not found'); } else console.log('✓ repeated topic');
if (fingerprint('rdl', x) === h) { bad++; console.log('✗ an edited option must change the fingerprint'); } else console.log('✓ an edited option needs a new review');
process.exit(bad ? 1 : 0);
