# Hoarse / noisy voice: the words are there (text.py passes) but the speech itself is mixed with hiss.
# python3 hoarse.py ../../../app/public/audio/S/*.mp3      -> clips to voice again: harmonicity < 0.62 and flatness > 0.0075
import sys,subprocess,numpy as np,os
from multiprocessing import Pool
def an(f):
    sr=16000;x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','1','-ar','16000','-'],capture_output=True).stdout,np.int16).astype(float)/32768
    N=1024;H=256
    if len(x)<4*N: return f,None
    F=np.lib.stride_tricks.sliding_window_view(x,N)[::H];db=10*np.log10((F**2).mean(1)+1e-12);w=np.hanning(N)
    S=np.abs(np.fft.rfft(F*w,2*N,axis=1))**2;ac=np.fft.irfft(S,axis=1);aw=np.fft.irfft(np.abs(np.fft.rfft(w,2*N))**2)
    h=((ac/(ac[:,:1]+1e-9))[:,40:230]/(aw[40:230]/aw[0])).max(1);act=db>db.max()-22
    P=np.abs(np.fft.rfft(F*w,axis=1))**2+1e-12;fl=np.exp(np.log(P[:,10:500]).mean(1))/P[:,10:500].mean(1)
    return f,(round(float(np.median(h[act])),3),round(float((h[act]>.6).mean()),3),round(float(np.median(fl[act])),4),round(len(x)/sr,1))
if __name__=='__main__':
    with Pool(2) as p: r=[(f,d) for f,d in p.imap_unordered(an,sys.argv[1:],16) if d]
    bad=sorted((x for x in r if x[1][0]<.62 and x[1][2]>.0075),key=lambda z:z[1][0])
    for f,d in bad: print(os.path.basename(f),'harmonicity',d[0],'flatness',d[2])
    print(len(bad),'of',len(r))
