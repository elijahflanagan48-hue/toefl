import sys,glob,os,json,subprocess,numpy as np
from multiprocessing import Pool
SR=24000;N=1024;H=512
fr=np.fft.rfftfreq(N,1/SR);win=np.hanning(N)
def scan(f):
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','1','-ar',str(SR),'-'],capture_output=True).stdout,np.int16).astype(np.float32)/32768
    if len(x)<N*4: return f,None
    n=(len(x)-N)//H+1
    F=np.lib.stride_tricks.sliding_window_view(x,N)[::H][:n]
    P=np.abs(np.fft.rfft(F*win,axis=1))**2+1e-12
    db=10*np.log10((F**2).mean(1)+1e-12)
    b=(fr>150)&(fr<9000);Q=P[:,b]
    fl=np.exp(np.log(Q).mean(1))/Q.mean(1)       # flatness: speech vowel ~0.01, white noise ~0.56
    # autocorr periodicity
    noisy=(fl>0.25)&(db>-50)
    # longest run (allow small gaps)
    k=11;s=np.convolve(noisy,np.ones(k)/k,'same')>0.7
    best=0;at=0;c=0
    for i,v in enumerate(s):
        c=c+1 if v else 0
        if c>best: best=c;at=i-c+1
    # noise floor: quiet frames level in pauses; tail
    q=np.percentile(db[db>-90] if (db>-90).any() else db,5)
    e=int(1.0*SR/H);t=db[-e:]
    return f,dict(dur=round(len(x)/SR,1),run=round(best*H/SR,2),at=round(at*H/SR,1),rdb=round(float(db[at:at+max(best,1)].mean()),1),floor=round(float(q),1),tail=round(float(t.mean()),1),tailmax=round(float(t.max()),1),tailfl=round(float(fl[-e:].mean()),2))
if __name__=='__main__':
    fs=sys.argv[2:]
    with Pool(2) as p: r=dict(p.imap_unordered(scan,fs,8))
    json.dump(r,open(sys.argv[1],'w'))
    v=[(k,d) for k,d in r.items() if d]
    print(len(v),'none:',[k for k,d in r.items() if not d])
    for key in('run','floor','tail'):
        print('==',key)
        for k,d in sorted(v,key=lambda z:-z[1][key])[:25]: print(os.path.basename(k),d)
