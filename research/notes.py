import json,urllib.request,time,re
U='http://127.0.0.1:11500/api/generate'
P=['Kofril','Tussnil DX','Bronchex','Febrikind','Coldaway']
N=[("4y M, fever 3 din se, ab peshab band since kal raat. Maa ne kofrill syrup diya tha, B.No KF-207",True,'Kofril','KF207'),
("Child 6y c/o cough. Passing urine normally. On Tussnil-DX.",False,'Tussnil DX',''),
("बच्चा 3 साल, दो दिन से पेशाब नहीं हुआ, चेहरे पर सूजन। दवा: कोफ्रिल सिरप बैच KF 207",True,'Kofril','KF207'),
("2y F creat 4.8, anuric x 36h, facial puffiness. Hx OTC cough syp (name not known)",True,'',''),
("5y M loose motion, thoda kam peshab but improved after ORS. No syrup.",False,'',''),
("Referred: oliguria, vomiting, creatinine rising. Pt took Kofril (kf-207) x4 days from local chemist",True,'Kofril','KF207'),
("fever, body pain, Febrikind given 5ml TDS. Urine o/p adequate.",False,'Febrikind',''),
("Bachhe ne kal se susu nahi kiya, ulti ho rahi hai. cold away wali dawa pi thi",True,'Coldaway',''),
("7y F cough+cold, Bronchex 5 ml. Review 3 days.",False,'Bronchex',''),
("3y M, nil urine output since yesterday morning, drowsy. Syrup 'Koffril' batch KF207 purchased at Parasia",True,'Kofril','KF207')]
def ask(chunk,base):
    t='\n'.join(f'{base+i+1}. {n[0]}' for i,n in enumerate(chunk))
    pr=f"""You read short clinic notes in English, Hindi or Hinglish. Known products: {', '.join(P)}.
For each note return: n (note number), low_urine (true only if the child is passing little or no urine now, an emergency sign), product (the closest known product, spelling may vary, or "" if none is named), batch (letters and digits only, or "").
Return only a JSON object {{"rows":[...]}}.
Notes:
{t}"""
    b=json.dumps({'model':'gemma4:e2b-it-qat','prompt':pr,'stream':False,'think':False,'format':'json','keep_alive':'5m','options':{'temperature':0,'num_predict':330,'num_ctx':2048}}).encode()
    return json.loads(urllib.request.urlopen(urllib.request.Request(U,b,{'Content-Type':'application/json'}),timeout=55).read())['response']
norm=lambda s:re.sub(r'[^A-Z0-9]','',str(s or '').upper()); t0=time.time(); ok=[0,0,0]; bad=[]
for k in range(0,len(N),5):
    rows=json.loads(ask(N[k:k+5],k))['rows']
    for r,n in zip(rows,N[k:k+5]):
        c=[bool(r.get('low_urine'))==n[1],norm(r.get('product'))==norm(n[2]),norm(r.get('batch'))==n[3]]
        for i in range(3): ok[i]+=c[i]
        if not all(c): bad.append((n[0][:60],r))
print(f'low urine {ok[0]}/10, product {ok[1]}/10, batch {ok[2]}/10, {time.time()-t0:.0f}s'); [print('  wrong:',b) for b in bad]
