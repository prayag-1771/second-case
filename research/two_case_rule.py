# What if we warn as soon as two hospitals name the same product? Same toy district and assumed rates as second_case.py.
import io,contextlib,numpy as np
with contextlib.redirect_stdout(io.StringIO()): import second_case as S
def first(ev,win=45):
    L=[]
    for d,s,p,t in ev:
        if p<0: continue
        L.append((d,s,p))
        if len({x[1] for x in L if x[0]>d-win and x[2]==p})>=2: return d,p
def count(ev,win=45):
    n=0;L=[];mute={}
    for d,s,p,t in ev:
        if p<0: continue
        L.append((d,s,p))
        if len({x[1] for x in L if x[0]>d-win and x[2]==p})>=2 and mute.get(p,-999)<d-win: n+=1; mute[p]=d
    return n
v=[];wrong=miss=0
for i in range(400):
    ev,sh,b=S.run(i,True,45); A=first(ev)
    if not A: miss+=1
    elif A[1]!=b: wrong+=1
    else: v.append(sum(1 for e in ev if e[3] and e[0]<=A[0]))
f=[count(S.run(10000+i,False,365)[0]) for i in range(300)]
print(f'two-hospital rule: right product first {len(v)}/400, wrong product first {wrong}, missed {miss}; children ill at warning: median {np.median(v):.0f}')
print(f'false warnings per year with no bad syrup: mean {np.mean(f):.1f}')
