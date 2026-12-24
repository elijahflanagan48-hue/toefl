import sys,os,re,json,math,subprocess,glob,numpy as np
from multiprocessing import Pool
from pocketsphinx import Decoder,get_model_path
MP=get_model_path()+'/en-us/'
DICT={l.split()[0] for l in open(MP+'cmudict-en-us.dict') if '(' not in l.split()[0]}
R=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../..'))+'/'
def norm(t):
    t=t.lower().replace('’',"'").replace('-',' ').replace('—',' ')
    return [w.strip("'") if w.strip("'") in DICT else w for w in re.findall(r"[a-z']+",t)]
def arpa(ws,path):
    s=['<s>']+ws+['</s>'];from collections import Counter
    u=Counter(s);b=Counter(zip(s,s[1:]));n=sum(u.values());V=list(u)
    L=['\\data\\',f'ngram 1={len(V)}',f'ngram 2={len(b)}','','\\1-grams:']
    L+=[f'{math.log10(u[w]/n):.4f} {w} -1.0' for w in V]+['','\\2-grams:']
    L+=[f'{math.log10(.9*c/u[a]):.4f} {a} {d}' for (a,d),c in b.items()]+['','\\end\\','']
    open(path,'w').write('\n'.join(L))
def lev(a,b):
    # align; return per-ref ok flags
    D=np.zeros((len(a)+1,len(b)+1),int);D[:,0]=range(len(a)+1);D[0]=range(len(b)+1)
    for i in range(1,len(a)+1):
        for j in range(1,len(b)+1): D[i,j]=min(D[i-1,j]+1,D[i,j-1]+1,D[i-1,j-1]+(a[i-1]!=b[j-1]))
    ok=[0]*len(a);i,j=len(a),len(b)
    while i and j:
        if a[i-1]==b[j-1] and D[i,j]==D[i-1,j-1]: ok[i-1]=1;i-=1;j-=1
        elif D[i,j]==D[i-1,j]+1:i-=1
        elif D[i,j]==D[i,j-1]+1:j-=1
        else:i-=1;j-=1
    return D[-1,-1],ok
def one(a):
    f,text=a
    try:
        ref=[w for w in norm(text) if w in DICT]
        if not ref: return f,None
        p=f'/tmp/w/{os.getpid()}.lm';arpa(ref,p)
        d=Decoder(hmm=MP+'en-us',lm=p,dict=MP+'cmudict-en-us.dict',logfn='/dev/null',lw=6)
        x=subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','1','-ar','16000','-'],capture_output=True).stdout
        d.start_utt();d.process_raw(x,full_utt=True);d.end_utt()
        h=[re.sub(r'\(\d+\)','',s.word) for s in d.seg()];h=[w for w in h if w[0] not in '<[']
        e,ok=lev(ref,h)
        # longest run of missed words
        r=b=at=0
        for i,o in enumerate(ok):
            r=0 if o else r+1
            if r>b:b=r;at=i
        return f,dict(wer=round(float(e)/len(ref),3),n=len(ref),miss=b,where=' '.join(ref[max(0,at-b+1):at+1])[:90])
    except Exception as ex: return f,dict(wer=9,n=0,miss=0,where=repr(ex)[:80])
if __name__=='__main__':
    kind=sys.argv[1];J=[]
    if kind in('L','new'):
        for i in json.load(open(R+'content/listening/items.json')):
            f=(R+'app/public/audio/L/' if kind=='L' else '/tmp/new/')+i['short']+'.mp3'
            if os.path.exists(f): J.append((f,' '.join(l['text'] for l in i['transcript'])))
    else: J=json.load(open(sys.argv[2]))
    with Pool(2) as p: r=dict(p.imap_unordered(one,J,4))
    json.dump(r,open(f'/tmp/asr_{kind}.json','w'))
    v=[(os.path.basename(k),d) for k,d in r.items() if d];print(len(v),'median WER',np.median([d['wer'] for _,d in v]))
    for k,d in sorted(v,key=lambda z:-z[1]['wer'])[:int(sys.argv[-1]) if sys.argv[-1].isdigit() else 30]: print(k,d)
