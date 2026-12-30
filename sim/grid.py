import os, sys, random, statistics as st
import importlib
pb, cap = float(sys.argv[1]), float(sys.argv[2])
os.environ["PB"]=str(pb); os.environ["PBMAX"]=str(cap)
import balance_sim as b
def med(n, together=True, runs=6, **kw):
    r=[b.run(n, random.Random(s*7919+n), together=together, **kw) for s in range(runs)]
    r=[x for x in r if x is not None]
    return st.median(r) if r else float('nan')
print(f"PB={pb} CAP={cap}")
print("together:", {n: round(med(n),1) for n in (2,3,4,6,10,20,50)})
print("solo(h):", round(med(1,together=False,mix=(0,1,0))/24,1),"일 | 6명 흩어짐:", round(med(6,together=False)/24,1),"일 | 50 흩어짐:", round(med(50,together=False)/24,1),"일")
