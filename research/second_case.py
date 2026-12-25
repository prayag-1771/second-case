# Toy district: does pooling signals catch one bad syrup batch earlier than each hospital alone? All rates are my assumptions.
import numpy as np
from math import comb
def tail(x,n,s): return 1.0-sum(comb(n,k)*s**k*(1-s)**(n-k) for k in range(x))
SITES=12; BR=15
def run(seed,bad,days):
    r=np.random.default_rng(seed); share=r.dirichlet(np.ones(BR)*4); w=r.dirichlet(np.ones(SITES)*3); b=int(r.integers(BR)); ev=[]
    for d in range(days):
        for _ in range(r.poisson(0.12)): ev.append((d,int(r.choice(SITES,p=w)),int(r.choice(BR,p=share)),0))
        if bad:
            for _ in range(r.poisson(0.6)): ev.append((d+int(r.integers(3,8)),int(r.choice(SITES,p=w)),b,1))
    ev.sort(key=lambda e:e[0]); out=[]
    for d,s,p,t in ev:
        u=r.random(); out.append((d,s,p if u<.55 else (-1 if u<.9 else int(r.integers(BR))),t))  # 55% right product, 35% missing, 10% wrong
    return out,share,b
def alarm(ev,share,only=None,win=45,quorum=2,a=.001):
    L=[]
    for d,s,p,t in ev:
        if only is not None and s!=only: continue
        L.append((d,s,p))
        if p<0: continue
        R=[x for x in L if x[0]>d-win and x[2]>=0]; H=[x for x in R if x[2]==p]
        if len(H)>=2 and len({x[1] for x in H})>=quorum and tail(len(H),len(R),share[p])<a/BR: return d,p
    return None
def summ(q,name,N=400):
    days=[];cases=[];miss=wrong=0
    for i in range(N):
        ev,sh,b=run(i,True,45)
        if name=='shared': A=alarm(ev,sh,quorum=2)
        else:
            c=[x for x in (alarm(ev,sh,only=s,quorum=1) for s in range(SITES)) if x]; A=min(c) if c else None
        if not A: miss+=1; continue
        if A[1]!=b: wrong+=1; continue
        days.append(A[0]); cases.append(sum(1 for e in ev if e[3] and e[0]<=A[0]))
    print(f'{name:7s} found {len(days)}/{N}, missed {miss}, blamed wrong product {wrong}; median day {np.median(days):.0f} (90% by {np.percentile(days,90):.0f}); victims so far: median {np.median(cases):.0f}')
summ(2,'alone'); summ(2,'shared')
f=sum(alarm(*run(10000+i,False,365)[:2],quorum=2) is not None for i in range(300)); print(f'false alarms with no bad batch: {f} in 300 simulated years')
