// Lists every Complete the Words gap (4+ letters) that another common word from the bank would also fill (same visible letters, same length).
// node content/import/ctw-check.mjs — read the output: fix a gap only if the other word also makes sense in the sentence.
import { makeCtw } from '../../app/src/lib/ctw.js';
import { readFileSync } from 'node:fs';
const R=f=>readFileSync(new URL('../'+f, import.meta.url),'utf8');
const freq={};for(const f of ['reading/ctw.json','reading/rap.json','reading/rdl.json','writing/discussion.json','writing/email.json','listening/items.json'])for(const w of R(f).replace(/\\n/g,' ').match(/\b[a-zA-Z]+\b/g)){const k=w.toLowerCase();freq[k]=(freq[k]||0)+1}
const ws=Object.keys(freq).filter(w=>freq[w]>=6);
const all=JSON.parse(R('reading/ctw.json'));let n=0;
for(const x of all){const c=makeCtw(x.text,10);const out=[];
 c.parts.forEach((p,i)=>{if(p.gap===undefined)return;const w=(p.keep+p.miss).toLowerCase();if(w.length<4)return;
 const alt=ws.filter(v=>v!==w&&v.length===w.length&&v.startsWith(p.keep.toLowerCase()));if(!alt.length)return;
 const s=a=>a.map(q=>q.t??(q.pre+q.keep+q.miss+q.post)).join('');n++;
 out.push(`  ${s(c.parts.slice(Math.max(0,i-8),i)).trim()} [${w}] ${s(c.parts.slice(i+1,i+7)).trim()}  <> ${alt.sort((a,b)=>freq[b]-freq[a]).slice(0,7).join(',')}`)});
 if(out.length)console.log(x.id.slice(6)+'\n'+out.join('\n'))}
console.log(n);
