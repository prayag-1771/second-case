# Earthquake-style tracing: from WHERE and WHEN the first few sick children appear, which wholesaler sent the bad batch?
# Toy network, my assumptions: 25 wholesalers, 300 chemists each buying from 1-3 of them, delivery 1-6 days, illness 3-7 days after sale.
import numpy as np
W,C,N=25,300,1500; lag=np.zeros(40)
def world(r):
    pos=r.random((W,2)); cp=r.random((C,2)); d=np.linalg.norm(cp[:,None]-pos[None],axis=2); A=np.zeros((C,W),bool)
    for c in range(C):
        p=np.exp(-d[c]*5); A[c,r.choice(W,r.integers(1,4),replace=False,p=p/p.sum())]=True
    return A,1+np.minimum(5,(d*6).astype(int))
def cases(r,A,D,s,k):
    shops=np.flatnonzero(A[:,s]); ev=[]
    while len(ev)<200:
        c=r.choice(shops); ev.append((D[c,s]+r.integers(0,30)+r.integers(3,8),c))
    ev.sort(); out=[]
    for t,c in ev[:k]:
        u=r.random(); out.append((t,c if u<.6 else (-1 if u<.9 else int(r.integers(C)))))   # chemist: 60% right, 30% unknown, 10% wrong
    return out
def score(o,A,D,time):
    L=np.zeros(W); n=A.sum(0)
    for t,c in o:
        if c<0: continue
        L+=np.log(np.where(A[c],.85/n,.15/C))
    if time:
        T=np.array([t for t,c in o if c>=0]); S=[c for _,c in o if c>=0]
        if len(S)>1:
            for w in range(W):
                e=T-D[S,w]; L[w]-=.02*np.var(e-e.min())
    return L
for k in (3,5,8,12):
    a=b=top3=0
    for i in range(N):
        r=np.random.default_rng(i); A,D=world(r); s=int(r.integers(W)); o=cases(r,A,D,s,k)
        x=score(o,A,D,False); y=score(o,A,D,True); a+=np.argmax(x)==s; b+=np.argmax(y)==s; top3+=s in np.argsort(-x)[:3]
    print(f'{k:2d} sick children: right wholesaler first {a/N:.0%} (places only), {b/N:.0%} (places + timing); in top 3: {top3/N:.0%}; blind guess 4%')
