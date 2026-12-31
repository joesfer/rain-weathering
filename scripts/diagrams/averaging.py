"""Draw why averaged water hides the tracks: the effect of water on metal saturates.

    python3 scripts/diagrams/averaging.py [out_dir]

The curve is the metal model's rule for running water, 1 - exp(-q / 60 mm), copied
from src/patina/corrosion.ts. The two colours are schematic.
"""
import os, sys, numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
out = (sys.argv[1] if len(sys.argv) > 1 else 'diagrams').rstrip('/') + '/'
os.makedirs(out, exist_ok=True)
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'copper-patina'})
INK='#6f6f6f'; TEAL='#1D9E75'; CORAL='#D85A30'
wet=lambda q:1-np.exp(-np.asarray(q,float)/60)
DARK=np.array([.16,.15,.12]); PALE=np.array([.62,.67,.50]); col=lambda s:DARK+(PALE-DARK)*np.asarray(s)[...,None]
n=20; tracks=np.zeros(n); tracks[[2,7,11,17]]=300; mean=np.full(n,tracks.mean())
assert mean[0]==60
print('mean',mean[0],'wetness of mean',wet(60),'mean wetness',wet(tracks).mean())
fig=plt.figure(figsize=(8.6,4.3)); g=fig.add_gridspec(2,2,width_ratios=[1.15,1],height_ratios=[1,1],wspace=.18,hspace=.62)
for r,(q,name,c) in enumerate(((tracks,'Rivulets: 1 place in 5 gets 300 mm',TEAL),(mean,'Averaged: every place gets 60 mm',CORAL))):
    a=fig.add_subplot(g[r,0]); a.bar(range(n),q,width=.8,color=c); a.set_ylim(-150,330); a.set_xlim(-.6,n-.4)
    a.imshow(col(wet(q))[None],extent=(-.5,n-.5,-140,-30),aspect='auto',interpolation='nearest')
    a.axhline(0,color=INK,lw=.8); a.set_title(name,color=c,size=10.5,loc='left',weight='bold'); a.axis('off')
    a.text(-.9,150,'water',rotation=90,color=INK,size=9.5,va='center',ha='right'); a.text(-.9,-85,'colour',rotation=90,color=INK,size=9.5,va='center',ha='right')
a=fig.add_subplot(g[:,1]); q=np.linspace(0,330,300); a.plot(q,wet(q),color=INK,lw=2)
a.plot([0,300],[0,wet(300)],'o',color=TEAL,ms=9,zorder=3); a.plot(60,wet(60),'o',color=CORAL,ms=9,zorder=3)
a.annotate('between tracks: dark',(0,0),(28,.04),color=TEAL,size=10,va='center'); a.annotate('in a track: pale',(300,1),(300,.88),color=TEAL,size=10,ha='center')
a.annotate('the average:\ngreen everywhere',(60,.63),(82,.52),color=CORAL,size=10,va='center')
a.set_xlabel('water running past, in mm of rain collected',color=INK,size=10); a.set_ylabel('effect on the metal, 0 to 1',color=INK,size=10)
a.set_ylim(-.05,1.08); a.set_xlim(-12,330); a.tick_params(colors=INK,labelsize=9); a.patch.set_alpha(0)
for k,s in a.spines.items(): s.set_visible(k in('left','bottom')); s.set_color(INK)
fig.savefig(out + 'Averaging hides the tracks.svg', transparent=True, bbox_inches='tight', pad_inches=.05, metadata={'Date': None})
print('wrote', out)
