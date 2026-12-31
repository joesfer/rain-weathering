"""Draw what water does to a statue: rain lands, runs, drips and stands, and misses some places.

    python3 scripts/diagrams/what_water_does.py [out_dir]

A hand-drawn schematic; nothing in it is computed.
"""
import os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.path import Path
from matplotlib.patches import PathPatch
out = (sys.argv[1] if len(sys.argv) > 1 else 'diagrams').rstrip('/') + '/'
os.makedirs(out, exist_ok=True)
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'copper-patina'})
INK='#6f6f6f'; BLUE='#378ADD'; TEAL='#1D9E75'; CORAL='#D85A30'; PURPLE='#7F77DD'
fig,ax=plt.subplots(figsize=(8.6,6.4)); ax.set_xlim(-0.3,8.3); ax.set_ylim(-0.35,6.1); ax.set_aspect('equal'); ax.axis('off')
# A bust in profile on a plinth: head, chin overhang, neck, chest, belly, plinth with a shallow dish.
M,L,C=Path.MOVETO,Path.LINETO,Path.CURVE4
v=[(M,(3.0,1.2)),(L,(3.0,3.2)),(C,(2.9,3.7)),(C,(3.0,3.9)),(C,(3.1,4.0)),(C,(2.7,4.5)),(C,(2.9,5.2)),(C,(3.8,5.2)),
   (C,(4.6,5.2)),(C,(5.0,4.8)),(C,(4.95,4.35)),(C,(4.93,4.05)),(C,(4.75,3.92)),(C,(4.45,3.9)),
   (C,(4.2,3.88)),(C,(4.12,3.8)),(C,(4.12,3.6)),(C,(4.15,3.3)),(C,(5.4,3.25)),(C,(5.6,2.5)),
   (C,(5.7,1.95)),(C,(5.2,1.75)),(C,(4.85,1.66)),(C,(4.72,1.6)),(C,(4.7,1.5)),(C,(4.7,1.2)),
   (L,(4.7,1.2)),(C,(4.95,.86)),(C,(6.15,.86)),(C,(6.4,1.2)),(L,(6.6,1.2)),(L,(6.6,0)),(L,(1.6,0)),(L,(1.6,1.2)),(L,(3.0,1.2))]
ax.add_patch(PathPatch(Path([p for _,p in v],[c for c,_ in v]),fc='#8a8a8a',ec=INK,alpha=.22,lw=0))
ax.add_patch(PathPatch(Path([p for _,p in v],[c for c,_ in v]),fc='none',ec=INK,lw=1.4))
def arrow(a,b,c,ls='-',lw=1.6): ax.annotate('',b,a,arrowprops=dict(arrowstyle='-|>',color=c,lw=lw,ls=ls,shrinkA=0,shrinkB=0))
for x,y in ((3.2,5.12),(3.8,5.25),(4.4,5.08),(5.05,3.22),(5.42,2.95),(6.0,1.22)): arrow((x,y+.62),(x,y+.04),BLUE)
def curve(pts,c,lw=3):
    ax.add_patch(PathPatch(Path(pts,[M]+[C]*(len(pts)-1)),fc='none',ec=c,lw=lw,capstyle='round'))
curve([(4.62,5.0),(4.98,4.8),(5.06,4.5),(5.02,4.25)],TEAL); arrow((5.03,4.3),(4.95,4.02),TEAL,lw=2.4)
curve([(5.55,2.95),(5.72,2.6),(5.75,2.3),(5.6,2.05)],TEAL); arrow((5.62,2.08),(5.4,1.88),TEAL,lw=2.4)
arrow((4.72,3.86),(4.72,3.3),BLUE,ls=(0,(2,2))); arrow((5.2,1.72),(5.2,1.2),BLUE,ls=(0,(2,2)))
ax.add_patch(PathPatch(Path([(4.72,1.18),(4.95,.86),(6.15,.86),(6.38,1.18)],[M,C,C,C]),fc=BLUE,ec='none',alpha=.75))
curve([(4.34,3.86),(4.16,3.84),(4.08,3.72),(4.1,3.42)],PURPLE,4); curve([(4.95,1.68),(4.75,1.6),(4.72,1.5),(4.7,1.3)],PURPLE,4)
def lab(x,y,head,body,c,to,ha='left'):
    ax.text(x,y,head,color=c,size=12.5,weight='bold',ha=ha,va='bottom'); ax.text(x,y-.06,body,color=INK,size=10.5,ha=ha,va='top',linespacing=1.35)
    if to: ax.plot(*zip(*to),color=c,lw=.8,alpha=.7)
lab(0,5.1,'Rain lands','on what faces the sky\nand isn’t covered',BLUE,[(1.95,5.2),(2.95,5.2)])
lab(6.35,4.35,'Water runs','down over places\nno rain falls on',TEAL,[(6.25,4.45),(5.15,4.45)])
lab(0,3.45,'Shelter','stays dry',PURPLE,[(1.0,3.58),(4.02,3.58)])
lab(6.35,3.05,'Drops fall','from overhangs onto\nwhatever is below',BLUE,None)
ax.plot([6.25,4.8],[3.3,3.55],color=BLUE,lw=.8,alpha=.7)
lab(6.9,1.35,'Water stands','in dips, then\nspills over',BLUE,[(6.8,1.42),(6.35,1.2)])
fig.savefig(out + 'What water does.svg', transparent=True, bbox_inches='tight', pad_inches=.05, metadata={'Date': None})
print('wrote', out)
