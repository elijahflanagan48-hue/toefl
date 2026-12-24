import sys,os,json,subprocess,numpy as np
from multiprocessing import Pool
SR=16000;N=1024;H=256
def scan(f):
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','1','-ar',str(SR),'-'],capture_output=True).stdout,np.int16).astype(np.float32)/32768
    if len(x)<N*3: return f,None
    F=np.lib.stride_tricks.sliding_window_view(x,N)[::H]
    db=10*np.log10((F**2).mean(1)+1e-12)
    w=np.hanning(N);S=np.abs(np.fft.rfft(F*w,2*N,axis=1))**2;ac=np.fft.irfft(S,axis=1);aw=np.fft.irfft(np.abs(np.fft.rfft(w,2*N))**2)
    r=(ac/(ac[:,:1]+1e-9))[:,40:230]/(aw[40:230]/aw[0]); hnr=r.max(1)
    fr=np.fft.rfftfreq(2*N,1/SR);hi=S[:,(fr>3500)].sum(1)/(S.sum(1)+1e-9)
    act=db>-42; voi=act&(hnr>0.6)
    W=int(1.5*SR/H);res=[]
    ca=np.concatenate([[0],np.cumsum(act)]);cv=np.concatenate([[0],np.cumsum(voi)]);ch=np.concatenate([[0],np.cumsum(hi*act)])
    best=(9,0,0)
    for i in range(0,max(1,len(act)-W),4):
        a=ca[min(i+W,len(act))]-ca[i]
        if a<0.45*W and len(act)>W: continue
        v=(cv[min(i+W,len(act))]-cv[i])/max(a,1)
        if v<best[0]: best=(round(float(v),3),round(i*H/SR,1),round(float((ch[min(i+W,len(act))]-ch[i])/max(a,1)),2))
    # longest unvoiced active run in s (gaps of silence break after .25s)
    run=0;b=0;at=0;q=0
    for i in range(len(act)):
        if voi[i] : run=0;q=0
        elif act[i]: run+=1;q=0
        else:
            q+=1
            if q>16: run=0
        if run>b:b=run;at=i
    return f,dict(dur=round(len(x)/SR,1),minv=best[0],at=best[1],hi=best[2],unv=round(b*H/SR,2),uat=round(at*H/SR,1))
if __name__=='__main__':
    with Pool(2) as p: r=dict(p.imap_unordered(scan,sys.argv[2:],8))
    json.dump(r,open(sys.argv[1],'w'))
    v=[(os.path.basename(k),d) for k,d in r.items() if d]
    for key,s in(('minv',1),('unv',-1)):
        print('==',key)
        for k,d in sorted(v,key=lambda z:s*z[1][key])[:28]: print(k,d)
