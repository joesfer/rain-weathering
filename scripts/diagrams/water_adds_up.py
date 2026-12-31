"""Draw water adding up from surfel to surfel on the flat 30 degree incline of the cantilever.

    python3 scripts/diagrams/water_adds_up.py <data.json> [out_dir]

The surfels and the flow graph come from scripts/export-diagram-data.mts, which runs
the real sampling and flow code.
"""
import os, sys, json, math, numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch
D=json.load(open(sys.argv[1])); P=np.array(D['P']).reshape(-1,3); N=np.array(D['N']).reshape(-1,3)
ang=math.radians(30); up=np.array([math.sin(ang),math.cos(ang),0]); dd=np.array([math.cos(ang),-math.sin(ang),0])
a=(P-np.array([3,.75,0]))@dd; z=P[:,2]
patch=np.where((N@up>.9999)&(abs(a)<.21)&(abs(z)<.33))[0]; ps=set(patch.tolist())
water=dict.fromkeys(patch.tolist(),1.0); links=[]
for i in sorted(ps,key=lambda i:-P[i,1]):
    for k in range(D['go'][i],D['go'][i+1]):
        j,f=D['gt'][k],D['gf'][k]
        if j in ps and f>0: water[j]+=water[i]*f; links.append((i,j,water[i]*f))
top=max(water.values()); print(len(ps),'surfels, most water',round(top,1))
out = (sys.argv[2] if len(sys.argv) > 2 else 'diagrams').rstrip('/') + '/'
os.makedirs(out, exist_ok=True)
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'copper-patina'})
INK='#6f6f6f'; BLUE='#378ADD'
fig,ax=plt.subplots(figsize=(8.6,5.7)); xy=lambda i:(z[i],-a[i])
for i in ps:
    for j in D['ni'][D['no'][i]:D['no'][i+1]]:
        if j in ps and j>i: ax.plot(*zip(xy(i),xy(j)),color=INK,alpha=.2,lw=.6,zorder=1)
for i,j,w in links:
    if w<.12: continue
    ax.add_patch(FancyArrowPatch(xy(i),xy(j),arrowstyle='-|>',mutation_scale=7+1.1*w,lw=.5+.62*w,color=BLUE,alpha=.8,shrinkA=2,shrinkB=3,zorder=2))
ax.scatter(*zip(*[xy(i) for i in ps]),s=[14+16*water[i] for i in ps],c='#1D9E75',edgecolors='white',linewidths=.8,zorder=3)
ax.annotate('',(-.375,-.17),(-.375,.17),arrowprops=dict(arrowstyle='-|>',color=INK,lw=1.4)); ax.text(-.39,0,'downhill',rotation=90,va='center',ha='right',color=INK,size=11)
ax.set_xlim(-.42,.35); ax.set_ylim(-.23,.23); ax.set_aspect('equal'); ax.axis('off')
fig.savefig(out + 'Water adds up.svg', transparent=True, bbox_inches='tight', pad_inches=.05, metadata={'Date': None})
print('wrote', out)
