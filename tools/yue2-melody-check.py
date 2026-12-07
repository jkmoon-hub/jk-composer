# 결과 음악이 가수 멜로디를 따라가는지 대략 확인: 음 구간마다 기대 음이름이 가장 강한지(1위·3위 안) 센다. 반주 섞인 전체 소리라 "가수가 불렀다"의 증거는 아니고 "멜로디를 지켰다"의 대략 증거.
# 사용: python -I yue2-melody-check.py 멜로디.json wav폴더   (wav 이름: std.wav, sing.wav 고정 — 바꾸려면 아래 목록 수정)
import json,sys,wave,numpy as np
sys.stdout.reconfigure(encoding='utf-8')
M=json.load(open(sys.argv[1])); bpm=M['bpm']; notes=M['notes']
def load(p):
    w=wave.open(p); n=w.getnframes(); x=np.frombuffer(w.readframes(n),dtype=np.int16).astype(np.float32)/32768; return x,w.getframerate()
def sal(seg,sr):
    # harmonic-sum salience per semitone 48..84 (C3..C6)
    seg=seg*np.hanning(len(seg)); N=1<<int(np.ceil(np.log2(len(seg)*4))); S=np.abs(np.fft.rfft(seg,N)); f=np.fft.rfftfreq(N,1/sr)
    out=[]
    for m in range(48,85):
        f0=440*2**((m-69)/12); s=0
        for h in range(1,6):
            fh=f0*h
            if fh>3500: break
            i=np.argmin(abs(f-fh)); s+=S[max(0,i-2):i+3].max()/h**0.5
        out.append(s)
    return np.array(out)
def run(path):
    x,sr=load(path); res=[]
    for n in notes:
        t0=n['s']/8*60/bpm; t1=(n['s']+n['du'])/8*60/bpm
        a=t0+0.25*(t1-t0); b=t1-0.1*(t1-t0)
        if b-a<0.12: b=a+0.12
        seg=x[int(a*sr):int(b*sr)]
        if len(seg)<500: continue
        s=sal(seg,sr); pcs=np.zeros(12)
        for k,v in enumerate(s): pcs[(48+k)%12]+=v
        exp=n['p']%12; rank=(pcs>pcs[exp]).sum()
        top=s.argmax()+48
        res.append((t0,n['p'],rank,top))
    return res
for name in ['std','sing']:
    r=run(f'{sys.argv[2]}/{name}.wav'); rk=np.array([q[2] for q in r])
    top1=(rk==0).mean(); top3=(rk<=2).mean()
    # control: shift expected pitch class by k semitones
    print(f'{name}: 음 {len(r)}개  기대 음이름 1위 {top1*100:.0f}%  3위안 {top3*100:.0f}%  (우연이면 8%·25%)')
    # per-time-segment (4 quarters)
    ts=np.array([q[0] for q in r]); 
    for lo,hi in [(0,23),(23,46),(46,69),(69,95)]:
        m=(ts>=lo)&(ts<hi); 
        if m.sum(): print(f'   {lo:>2}~{hi:>2}s  {m.sum():>3}음  1위 {(rk[m]==0).mean()*100:.0f}%  3위안 {(rk[m]<=2).mean()*100:.0f}%')

print('--- 구간별 시간 어긋남 보정 (±3s 탐색)')
def run_off(x,sr,off,lo,hi):
    rk=[]
    for n in notes:
        t0=n['s']/8*60/bpm
        if not(lo<=t0<hi): continue
        t1=(n['s']+n['du'])/8*60/bpm; a=t0+0.25*(t1-t0)+off; b=t1-0.1*(t1-t0)+off
        if b-a<0.12: b=a+0.12
        if a<0: continue
        seg=x[int(a*sr):int(b*sr)]
        if len(seg)<500: continue
        s=sal(seg,sr); pcs=np.zeros(12)
        for k,v in enumerate(s): pcs[(48+k)%12]+=v
        rk.append((pcs>pcs[n['p']%12]).sum())
    return np.array(rk)
for name in ['std','sing']:
    x,sr=load(f'{sys.argv[2]}/{name}.wav')
    for lo,hi in [(0,23),(23,46),(46,69),(69,95)]:
        best=max(((run_off(x,sr,o,lo,hi)==0).mean(),o) for o in np.arange(-3,3.01,0.25))
        print(f'{name} {lo:>2}~{hi:>2}s  최고 1위 {best[0]*100:.0f}%  (어긋남 {best[1]:+.2f}s)')
