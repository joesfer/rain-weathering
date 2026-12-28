"""Draw the geometry diagrams in the method note as SVG files.

    python3 scripts/draw-method-diagrams.py [out_dir]

Each diagram is a hand-placed 2D cross-section, not a render of real data, except the surfel
sampling panel, which runs the same dart throwing on a seeded square of candidates.
"""
import math, random
import sys, os
OUT=(sys.argv[1] if len(sys.argv)>1 else 'diagrams').rstrip('/')+'/'
os.makedirs(OUT, exist_ok=True)
INK='#8a8a8a'; SURF='#8a8a8a'; TEAL='#1D9E75'; CORAL='#D85A30'; BLUE='#378ADD'; AMBER='#BA7517'; PURPLE='#7F77DD'
FONT='font-family="-apple-system, system-ui, sans-serif"'
def svg(w,h,body,title):
    import re
    cols=sorted(set(re.findall(r'url\(#pa-([0-9A-Fa-f]{6})\)',body)))
    defs=''.join(f'<marker id="pa-{c}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#{c}"/></marker>' for c in cols)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" style="width:100%;max-width:{w}px;height:auto" role="img"><title>{title}</title><defs>{defs}</defs>{body}</svg>'
def t(x,y,s,anchor='start',size=13,fill=INK,weight=400):
    s=s.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')
    return f'<text x="{x:.1f}" y="{y:.1f}" {FONT} font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}">{s}</text>'
def line(x1,y1,x2,y2,c=INK,w=1.2,dash=None,arrow=False,op=1):
    d=f' stroke-dasharray="{dash}"' if dash else ''
    a=f' marker-end="url(#pa-{c[1:]})"' if arrow else ''
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{c}" stroke-width="{w}"{d}{a} opacity="{op}"/>'
def circ(x,y,r,fill='none',stroke='none',w=1,dash=None,op=1):
    d=f' stroke-dasharray="{dash}"' if dash else ''
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{w}"{d} opacity="{op}"/>'
def poly(pts,fill=SURF,op=0.18,stroke=SURF,w=1):
    p=' '.join(f'{x:.1f},{y:.1f}' for x,y in pts)
    return f'<polygon points="{p}" fill="{fill}" fill-opacity="{op}" stroke="{stroke}" stroke-width="{w}"/>'
def save(name,s): open(OUT+name,'w').write(s)

# 1. Surfel sampling: one seeded stream of candidates, read twice
random.seed(3)
W,H=780,560; b=[]
# The stream: candidates exist one at a time, made from three random numbers each.
b.append(t(30,28,'One seeded stream of candidates, generated one at a time and never stored',weight=500))
sx=30; sy=44; tw=46
for k in range(12):
    x=sx+k*(tw+6)
    b.append(f'<rect x="{x}" y="{sy}" width="{tw}" height="26" rx="4" fill="none" stroke="{INK}" stroke-width="1"/>')
    b.append(t(x+tw/2,sy+17,f'c{k+1}','middle',size=12))
b.append(t(sx+12*(tw+6)+4,sy+17,'… cN',size=12))
b.append(t(30,sy+46,'Each candidate takes 3 random numbers: one picks a triangle by inverting the cumulative area table (binary search),',size=12))
b.append(t(30,sy+62,'two pick a point in it (square-root-warped barycentrics). N = 16 per spacing² of surface. The same seed replays the same stream.',size=12))
# arrows to the two passes
b.append(line(190,sy+74,190,148,c=INK,arrow=True)); b.append(line(580,sy+74,580,148,c=INK,arrow=True))
b.append(t(198,134,'read once',size=12)); b.append(t(588,134,'same seed, read again',size=12))
box=(30,190,350,475); box2=(420,190,740,475)
b.append(f'<clipPath id="clip1"><rect x="{box[0]}" y="{box[1]}" width="{box[2]-box[0]}" height="{box[3]-box[1]}"/></clipPath>')
cand=[(random.uniform(0,320),random.uniform(0,285)) for _ in range(900)]
s=34
# Pass 1: dart throwing, shown part-way through the stream
M=260; acc=[]
for x,y in cand[:M]:
    if all((x-a)**2+(y-c)**2>=s*s for a,c in acc): acc.append((x,y))
nxt_acc=nxt_rej=None
for x,y in cand[M:]:
    blocked=[(a,c) for a,c in acc if (x-a)**2+(y-c)**2<s*s]
    if blocked and nxt_rej is None and 60<x<260 and 60<y<230: nxt_rej=((x,y),min(blocked,key=lambda p:(p[0]-x)**2+(p[1]-y)**2))
    if not blocked and nxt_acc is None and 40<x<280 and 40<y<250: nxt_acc=(x,y)
    if nxt_acc and nxt_rej: break
b.append(t(box[0],box[1]-24,'Pass 1: dart throwing',weight=500)); b.append(t(box[0],box[1]-8,'accept or reject each candidate as it arrives',size=12))
b.append(f'<rect x="{box[0]}" y="{box[1]}" width="{box[2]-box[0]}" height="{box[3]-box[1]}" fill="none" stroke="{INK}" stroke-width="0.6" opacity="0.4"/>')
(rx,ry),(bx,by)=nxt_rej
gx0=math.floor(rx/s)*s; gy0=math.floor(ry/s)*s
for i in range(-1,3):
    b.append(line(box[0]+gx0+i*s,box[1]+gy0-s,box[0]+gx0+i*s,box[1]+gy0+2*s,c=INK,w=0.6,op=0.5))
    b.append(line(box[0]+gx0-s,box[1]+gy0+i*s,box[0]+gx0+2*s,box[1]+gy0+i*s,c=INK,w=0.6,op=0.5))
b.append('<g clip-path="url(#clip1)">'+''.join(circ(box[0]+x,box[1]+y,s,fill=TEAL,op=0.06) for x,y in acc)+'</g>')
for x,y in acc:
    b.append(circ(box[0]+x,box[1]+y,4.5,fill=TEAL,stroke='#fff',w=1))
b.append(line(box[0]+rx,box[1]+ry,box[0]+bx,box[1]+by,c=CORAL,w=1.2,dash='3 2'))
d=5; X,Y=box[0]+rx,box[1]+ry
b.append(line(X-d,Y-d,X+d,Y+d,c=CORAL,w=2.2)); b.append(line(X-d,Y+d,X+d,Y-d,c=CORAL,w=2.2))
b.append(t(X+9,Y-7,'rejected: a surfel within s',size=11,fill=CORAL))
ax,ay=nxt_acc; X,Y=box[0]+ax,box[1]+ay
b.append(circ(X,Y,s,stroke=BLUE,w=1.2,dash='4 3')); b.append(circ(X,Y,5,fill=BLUE,stroke='#fff',w=1))
b.append(t(X,Y+s+14,'accepted: joins the surfels','middle',size=11,fill=BLUE))
b.append(t(box[0],box[3]+18,f'Part-way: {len(acc)} surfels from the first {M} candidates.',size=11))
b.append(t(box[0],box[3]+33,'Shaded discs have radius s. Only the 9 grid cells',size=11))
b.append(t(box[0],box[3]+48,'(27 in 3D) around a candidate are searched.',size=11))
# Pass 2: replay, assign each candidate to its nearest surfel
acc=[]
for x,y in cand:
    if all((x-a)**2+(y-c)**2>=s*s for a,c in acc): acc.append((x,y))
owner=[min(range(len(acc)),key=lambda k:(x-acc[k][0])**2+(y-acc[k][1])**2) for x,y in cand]
pal=[TEAL,BLUE,AMBER,PURPLE,CORAL]
col=[]
for k,(x,y) in enumerate(acc):
    used={col[j] for j in range(k) if (acc[j][0]-x)**2+(acc[j][1]-y)**2<(2.3*s)**2}
    col.append(next((c for c in pal if c not in used),pal[k%5]))
b.append(t(box2[0],box2[1]-24,'Pass 2: areas',weight=500)); b.append(t(box2[0],box2[1]-8,'give each replayed candidate to its nearest surfel',size=12))
for cc in pal:
    pts=[(x,y) for (x,y),o in zip(cand,owner) if col[o]==cc]
    b.append(f'<path d="'+''.join(f'M{box2[0]+x:.0f} {box2[1]+y:.0f}h0' for x,y in pts)+f'" stroke="{cc}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>')
for k,(x,y) in enumerate(acc): b.append(circ(box2[0]+x,box2[1]+y,4.5,fill=col[k],stroke='#fff',w=1))
b.append(t(box2[0],box2[3]+18,f'All {len(acc)} surfels. Each colour is one surfel\'s candidates:',size=11))
b.append(t(box2[0],box2[3]+33,'its Voronoi cell on the surface, by Monte Carlo.',size=11))
b.append(t(box2[0],box2[3]+48,'Area = candidates owned × mesh area ÷ N.',size=11))
save('Surfel sampling.svg',svg(W,H,''.join(b),'Surfel sampling'))

# 2. Neighbour edges, same-side rule (cross-section of a thin slab)
W,H=720,300; b=[]
y0,y1=130,160  # top and bottom of slab
b.append(poly([(40,y0),(680,y0),(680,y1),(40,y1)]))
tops=[(70+i*48,y0) for i in range(13)]; bots=[(94+i*48,y1) for i in range(12)]
for x,y in tops: b.append(circ(x,y,4.5,fill=TEAL)); b.append(line(x,y,x,y-18,c=TEAL,w=1,arrow=True))
for x,y in bots: b.append(circ(x,y,4.5,fill=BLUE)); b.append(line(x,y,x,y+18,c=BLUE,w=1,arrow=True))
cx,cy=tops[6]; R=2*48
b.append(circ(cx,cy,R,stroke=INK,w=1.2,dash='4 3'))
for x,y in tops:
    if 0<abs(x-cx)<R: b.append(line(cx,cy,x,y,c=TEAL,w=2.5))
for x,y in bots:
    if math.hypot(x-cx,y-cy)<R: b.append(line(cx,cy,x,y,c=CORAL,w=1.2,dash='3 3'))
b.append(circ(cx,cy,6,fill=TEAL,stroke='#fff',w=1.5))
b.append(line(cx,cy,cx+R*math.cos(-2.3),cy+R*math.sin(-2.3),c=INK)); b.append(t(cx-44,cy-50,'2s','middle'))
b.append(t(40,30,'Neighbour edges: same-side surfels within two spacings',weight=500))
b.append(line(40,262,70,262,c=TEAL,w=2.5)); b.append(t(78,266,'linked: normals within 60°'))
b.append(line(300,262,330,262,c=CORAL,w=1.2,dash='3 3')); b.append(t(338,266,'not linked: underside, normals 180° apart'))
b.append(t(40,290,'Thin slab in cross-section, thinner than the 2s radius. Arrows are normals.',size=12))
save('Neighbour edges and the same-side rule.svg',svg(W,H,''.join(b),'Neighbour edges and the same-side rule'))

# 3. Sky visibility rays
W,H=720,390; b=[]
gy=290
b.append(poly([(40,gy),(680,gy),(680,gy+30),(40,gy+30)]))
b.append(poly([(440,120),(640,120),(640,145),(440,145)]))
b.append(poly([(600,145),(640,145),(640,gy),(600,gy)]))
sx,sy=330,gy
angles=[math.asin(2*(k+0.5)/16-1) for k in range(16)]
L=210
def hit_occluder(x0,y0,dx,dy):
    best=None
    for (ax,ay,bx,by) in [(440,145,640,145),(440,120,440,145),(600,145,600,gy),(440,120,640,120)]:
        ex,ey=bx-ax,by-ay; den=dx*ey-dy*ex
        if abs(den)<1e-9: continue
        tt=((ax-x0)*ey-(ay-y0)*ex)/den; u=((ax-x0)*dy-(ay-y0)*dx)/den
        if tt>0 and 0<=u<=1 and (best is None or tt<best): best=tt
    return best
ox,oy=sx,sy-4
for a in angles:
    ang=-math.pi/2+a
    dx,dy=math.cos(ang),math.sin(ang)
    hit=hit_occluder(ox,oy,dx,dy)
    if hit is not None:
        b.append(line(ox,oy,ox+dx*hit,oy+dy*hit,c=CORAL,w=1.6)); b.append(circ(ox+dx*hit,oy+dy*hit,3,fill=CORAL))
    else:
        b.append(line(ox,oy,ox+dx*L,oy+dy*L,c=TEAL,w=1.6,arrow=True))
b.append(line(sx,sy,sx,sy-70,c=INK,w=2.5,arrow=True)); b.append(t(sx-30,sy-40,'n','end',size=14,fill='#444'))
b.append(circ(sx,sy,5,fill=TEAL,stroke='#fff',w=1.5))
b.append(t(40,30,'Sky visibility: 16 rays from the surfel, cosine-weighted about its normal',weight=500))
b.append(line(40,340,70,340,c=TEAL,w=1.6)); b.append(t(78,344,'open sky'))
b.append(line(170,340,200,340,c=CORAL,w=1.6)); b.append(t(208,344,'blocked'))
b.append(t(40,366,'Visibility = open rays / all rays; here 12/16. Rays bunch towards n, so sky overhead counts most.',size=12))
b.append(t(40,384,'On a wall, rays below the horizon count as blocked (ground), so an open wall scores 0.5.',size=12))
save('Sky visibility rays.svg',svg(W,H,''.join(b),'Sky visibility rays'))

# 4. Rain gathering
W,H=720,400; b=[]
gy=300
b.append(poly([(40,gy),(680,gy),(680,gy+30),(40,gy+30)]))
b.append(poly([(430,170),(640,170),(640,195),(430,195)]))  # overhang
b.append(poly([(600,195),(640,195),(640,gy),(600,gy)]))
tilt=math.radians(30)
d=(math.sin(tilt),math.cos(tilt))  # falling direction: right and down
for k in range(6):
    x0=70+k*55; y0=72
    b.append(line(x0,y0,x0+d[0]*45,y0+d[1]*45,c=BLUE,w=1.3,arrow=True))
b.append(t(70,50,'rain falls along d, tilted 30° by the wind',fill=BLUE,size=12))
def gather(sx,label):
    out=[]
    for k in range(5):
        a=math.radians(-10+5*k)
        ang=math.atan2(-d[1],-d[0])+a
        dx,dy=math.cos(ang),math.sin(ang)
        hit=hit_occluder2(sx,gy-6,dx,dy)
        if hit is not None and hit<260:
            out.append(line(sx,gy-6,sx+dx*hit,gy-6+dy*hit,c=CORAL,w=1.6)); out.append(circ(sx+dx*hit,gy-6+dy*hit,3,fill=CORAL))
        else: out.append(line(sx,gy-6,sx+dx*200,gy-6+dy*200,c=TEAL,w=1.6,arrow=True))
    out.append(circ(sx,gy,5,fill=TEAL,stroke='#fff',w=1.5)); out.append(t(sx,gy+48,label,'middle',size=12))
    return out
def hit_occluder2(x0,y0,dx,dy):
    best=None
    for (ax,ay,bx,by) in [(430,195,640,195),(430,170,430,195),(600,195,600,gy),(430,170,640,170)]:
        ex,ey=bx-ax,by-ay; den=dx*ey-dy*ex
        if abs(den)<1e-9: continue
        tt=((ax-x0)*ey-(ay-y0)*ex)/den; u=((ax-x0)*dy-(ay-y0)*dx)/den
        if tt>0 and 0<=u<=1 and (best is None or tt<best): best=tt
    return best
b+=gather(250,'open: gets I·max(0, −d·n)')
b+=gather(560,'sheltered: gets 0')
b.append(t(40,30,'Rain gathering: rays from the surfel back up the rain, along −d',weight=500))
b.append(t(40,385,'Five of the 32 rays per wind direction, spread over a 10° cone around −d.',size=12))
save('Rain gathering rays.svg',svg(W,H,''.join(b),'Rain gathering rays'))

# 5. Drip landing: a drop that finds a surfel, and one that falls inside the mesh
W,H=1060,465; b=[]; S=40   # S: one spacing
def drop(x,y0,y1):
    out=[circ(x,y0,6,fill=BLUE,stroke='#fff',w=1.5),line(x,y0+3,x,y1-2,c=BLUE,w=2,dash='5 4',arrow=True)]
    return out+[circ(x,y1,2*S,stroke=INK,w=1.2,dash='4 3')]
def surfel(x,y,nx,ny): return line(x,y,x+13*nx,y+13*ny,c=TEAL,w=1.2)+circ(x,y,4,fill=TEAL)
b.append(t(40,30,'Lands: a surfel facing the drop lies within 2s',weight=500))
b.append(poly([(110,90),(390,90),(390,115),(110,115)]))
b.append(poly([(50,300),(450,300),(450,330),(50,330)]))
for x in range(130,391,S): b.append(circ(x,115,4,fill=BLUE)); b.append(line(x,115,x,129,c=BLUE,w=1,arrow=True))
for x in range(70,451,S): b.append(surfel(x,300,0,-1))
b+=drop(250,115,300)
b.append(circ(250,300,3.5,fill=CORAL)); b.append(circ(230,300,8,stroke=CORAL,w=2))
b.append(t(262,190,'ray straight down',fill=BLUE,size=12)); b.append(t(336,258,'search 2s around the hit',size=12))
b.append(t(40,432,'The drop lands on the ringed surfel: the nearest one that faces',size=12))
b.append(t(40,449,'the same way as the surface it hit and lies lower than its source.',size=12))
b.append(t(560,30,'Leaves the mesh: nothing within 2s faces the drop',weight=500))
b.append(poly([(640,75),(800,75),(800,95),(640,95)]))
outline=[(750,140),(820,140),(820,220),(1020,220),(1020,330),(620,330),(620,140),(690,140)]
for (x0,y0),(x1,y1) in zip(outline,outline[1:]): b.append(line(x0,y0,x1,y1,c=INK,w=1.6))
for x in (640,675,765,800): b.append(surfel(x,140,0,-1))
for x in range(840,1011,S): b.append(surfel(x,220,0,-1))
for x in range(640,1011,S): b.append(surfel(x,330,0,1))
for y in (180,220,260,300): b.append(surfel(620,y,-1,0))
b.append(surfel(820,180,1,0))
for y in (250,290): b.append(surfel(1020,y,1,0))
b+=drop(720,95,330)
b.append(line(712,322,728,338,c=CORAL,w=2.5)); b.append(line(712,338,728,322,c=CORAL,w=2.5))
b.append(t(850,275,'inside of the mesh',size=12))
b.append(t(560,432,'The drop falls through a gap and hits the floor from inside. The surfels there',size=12))
b.append(t(560,449,'face the other way (short lines are normals), so its water leaves the mesh.',size=12))
save('Drip landing.svg',svg(W,H,''.join(b),'Drip landing'))

# 6. Flow partition by slope
W,H=760,430; b=[]
def panel(ox,oy,heights,title):
    out=[t(ox,oy-150,title,weight=500)]
    angs=[math.radians(a) for a in (0,60,120,180,240,300)]
    hi=1.0
    pts=[(ox+110*math.cos(a)+130,oy+110*math.sin(a)) for a in angs]
    cx,cy=ox+130,oy
    drops=[hi-hh for hh in heights]; tans=[max(0,dd)/1.0 for dd in drops]
    e=max(tans); p=1.1+8.9*min(e,1)
    w=[(tt/e)**p if tt>0 else 0 for tt in tans]; tot=sum(w)
    for (x,y),hh,ww in zip(pts,heights,w):
        share=ww/tot
        if share>0.004: out.append(line(cx,cy,x,y,c=BLUE,w=1+16*share,op=0.85))
        else: out.append(line(cx,cy,x,y,c=INK,w=1,dash='3 3',op=0.6))
        out.append(circ(x,y,5,fill=TEAL))
        out.append(t(x,y+(22 if y>=cy else -12),f'{hh:+.2f}'.replace('+','')+ (f'  {share:.0%}' if share>0.004 else ''),'middle',size=12))
    out.append(circ(cx,cy,7,fill=TEAL,stroke='#fff',w=1.5)); out.append(t(cx-14,cy-12,'1.00','end',size=12))
    out.append(t(ox+130,oy+150,f'steepest tan β = {e:.2f}, p = {p:.1f}','middle',size=12))
    return out
# heights relative, horizontal distance 1 for all neighbours
b+=panel(40,190,[0.95,0.92,0.97,0.99,1.02,0.96],'Gentle: water spreads as a sheet')
b+=panel(400,190,[0.2,0.45,0.9,1.05,1.1,0.6],'Steep: water gathers into a thread')
b.append(t(40,395,'Heights of a surfel (centre) and six neighbours one unit away horizontally; width = share of the water.',size=12))
b.append(t(40,415,'Share ∝ (tan β_i)^p, tan β_i = drop / horizontal distance, p = 1.1 + 8.9·min(steepest tan β, 1). Higher neighbours get nothing.',size=12))
save('Flow partition by slope.svg',svg(W,H,''.join(b),'Flow partition by slope'))

# 6b. Downhill routing: two neighbours either side of the downhill direction
W,H=760,440; b=[]
def downhill_panel(ox,title,caption,single):
    out=[t(ox,30,title,weight=500)]
    cx,cy=ox+140,150; g=math.radians(82)   # downhill direction on the page, y down
    lower=[(28,104),(66,112),(127,100),(168,108)]; higher=[(228,104),(300,110)]
    left=min((a for a,_ in lower if a>=82)); right=max((a for a,_ in lower if a<82))
    share={left:(82-right)/(left-right),right:(left-82)/(left-right)}
    for a,r in lower+higher:
        x,y=cx+r*math.cos(math.radians(a)),cy+r*math.sin(math.radians(a))
        s=share.get(a,0)
        if single and s: s=1 if s>0.5 else 0
        if s: out.append(line(cx,cy,x,y,c=BLUE,w=1+16*s,op=0.85)); out.append(t(x+(14 if a<82 else -14),y+22,f'{s:.0%}','start' if a<82 else 'end',size=12))
        else: out.append(line(cx,cy,x,y,c=INK,w=1,dash='3 3',op=0.6))
        out.append(circ(x,y,5,fill=TEAL if (a,r) in lower else INK))
    out.append(line(cx,cy,cx+150*math.cos(g),cy+150*math.sin(g),c=CORAL,w=1.6,arrow=True))
    out.append(t(cx+150*math.cos(g)+6,cy+150*math.sin(g)+14,'downhill','middle',size=12,fill=CORAL))
    out.append(circ(cx,cy,7,fill=TEAL,stroke='#fff',w=1.5))
    for k,c in enumerate(caption): out.append(t(ox,350+18*k,c,size=12))
    return out
b+=downhill_panel(40,'Averaged water: split between two neighbours',['The two lower neighbours either side of the','downhill direction share the water, the closer','one in angle taking more.'],False)
b+=downhill_panel(420,'Rivulets: all of it to one neighbour',['One neighbour takes everything: the one that','best corrects how far the path has strayed','from its wanted direction so far.'],True)
b.append(circ(44,420,5,fill=TEAL)); b.append(t(56,424,'lower neighbour',size=12)); b.append(circ(174,420,5,fill=INK)); b.append(t(186,424,'higher neighbour: takes nothing',size=12))
save('Downhill routing and rivulets.svg',svg(W,H,''.join(b),'Downhill routing and rivulets'))

# 7. Crease crossing and low points
W,H=800,470; b=[]
b.append(t(40,30,'Crossing creases and low points (cross-sections)',weight=500))
# panel 1: convex edge of a tilted slab
b.append(t(40,62,'Convex edge: wraps round, then drips',size=12,weight=500))
b.append(poly([(50,90),(220,150),(212,172),(42,112)]))
pts=[(70,97),(110,111),(150,125),(190,139)]
for x,y in pts: b.append(circ(x,y,4.5,fill=TEAL))
for (x,y),(x2,y2) in zip(pts,pts[1:]+[(219,150)]): b.append(line(x+6,y-1,x2-6,y2-3,c=BLUE,w=1.5,arrow=True))
b.append(circ(216,161,4.5,fill=TEAL))
b.append(line(216,167,216,240,c=BLUE,w=1.6,dash='4 4',arrow=True))
b.append(t(40,270,'The top face has no lower same-side',size=12)); b.append(t(40,286,'neighbour at the rim, so it crosses the',size=12))
b.append(t(40,302,'crease to the end face; that faces',size=12)); b.append(t(40,318,'sideways with nowhere lower: drip.',size=12))
# panel 2: concave corner
X=300
b.append(t(X,62,'Concave corner: wall onto floor',size=12,weight=500))
b.append(poly([(X,90),(X+30,90),(X+30,230),(X,230)])); b.append(poly([(X,230),(X+200,230),(X+200,255),(X,255)]))
ws=[(X+30,y) for y in (105,140,175,210)]
for x,y in ws: b.append(circ(x,y,4.5,fill=TEAL))
for (x,y),(x2,y2) in zip(ws,ws[1:]): b.append(line(x+7,y+6,x2+7,y2-6,c=BLUE,w=1.5,arrow=True))
fl=[(X+55,230),(X+95,230),(X+135,230),(X+175,230)]
for x,y in fl: b.append(circ(x,y,4.5,fill=TEAL))
b.append(f'<path d="M {X+36} 214 Q {X+40} 228 {X+49} 228" fill="none" stroke="{AMBER}" stroke-width="2" marker-end="url(#pa-{AMBER[1:]})"/>')
b.append(t(X,286,'The wall\'s lowest surfel has no lower',size=12)); b.append(t(X,302,'same-side neighbour; the floor surfels',size=12))
b.append(t(X,318,'are lower, so it crosses onto them.',size=12))
# panel 3: thin part
X=560
b.append(t(X,62,'Thin part: never through it',size=12,weight=500))
b.append(poly([(X,150),(X+180,150),(X+180,162),(X,162)]))
b.append(circ(X+90,150,4.5,fill=TEAL)); b.append(line(X+90,150,X+90,130,c=TEAL,w=1,arrow=True))
b.append(circ(X+90,162,4.5,fill=BLUE)); b.append(line(X+90,162,X+90,182,c=BLUE,w=1,arrow=True))
b.append(line(X+97,151,X+97,161,c=CORAL,w=2))
b.append(t(X,270,'Within crossing distance, but the',size=12)); b.append(t(X,286,'normals are opposed and each surfel',size=12))
b.append(t(X,302,'lies behind the other\'s surface:',size=12)); b.append(t(X,318,'no edge.',size=12))
# low points
b.append(t(40,362,'Low points: nowhere lower to go, even across creases',size=12,weight=500))
b.append(f'<path d="M 50 380 Q 130 440 210 380" fill="{SURF}" fill-opacity="0.18" stroke="{SURF}"/>')
b.append(f'<path d="M 50 380 Q 130 440 210 380 Z" fill="{BLUE}" fill-opacity="0.22" stroke="none"/>')
b.append(line(200,380,222,394,c=BLUE,w=1.4,arrow=True))
b.append(circ(130,410,5,fill=TEAL)); b.append(line(130,410,130,388,c=TEAL,w=1,arrow=True)); b.append(t(230,414,'facing up: fills to its rim and spills',size=12))
b.append(f'<path d="M 400 380 L 560 380 Q 480 440 400 380 Z" fill="{SURF}" fill-opacity="0.18" stroke="{SURF}"/>')
b.append(circ(480,410,5,fill=TEAL)); b.append(line(480,416,480,458,c=BLUE,w=1.6,dash='4 4',arrow=True)); b.append(t(580,414,'facing sideways or down: drips',size=12))
save('Crease crossing and low points.svg',svg(W,H,''.join(b),'Crease crossing and low points'))

# 8. Field lookup
W,H=720,380; b=[]
b.append(t(40,30,'Field pass: one pixel, its surface point x, and the 27-cell lookup',weight=500))
R=70; gx0,gy0=150,70
for i in range(4): b.append(line(gx0+i*R,gy0,gx0+i*R,gy0+3*R,c=INK,w=1,op=0.5))
for j in range(4): b.append(line(gx0,gy0+j*R,gx0+3*R,gy0+j*R,c=INK,w=1,op=0.5))
b.append(t(gx0+1.5*R,gy0+3*R+20,'3×3 cells of size R shown; 3×3×3 in 3D','middle',size=12))
# surface curve through grid
xs=[gx0-20+k*8 for k in range(32)]
curve=[(x,gy0+120+18*math.sin((x-gx0)/40)) for x in xs]
b.append('<polyline points="'+' '.join(f'{x:.1f},{y:.1f}' for x,y in curve)+f'" fill="none" stroke="{SURF}" stroke-width="2.5"/>')
# thin part underneath (opposite face)
under=[(x,y+18) for x,y in curve]
b.append('<polyline points="'+' '.join(f'{x:.1f},{y:.1f}' for x,y in under)+f'" fill="none" stroke="{SURF}" stroke-width="1.5" stroke-dasharray="4 3"/>')
px=gx0+1.5*R; py=gy0+120+18*math.sin((px-gx0)/40)
for k in range(0,32,3):
    x,y=curve[k]; d=math.hypot(x-px,y-py)
    b.append(circ(x,y,4,fill=TEAL if d<R else INK,op=1 if d<R else 0.5))
    ux,uy=under[k]
    if abs(ux-px)<R: b.append(circ(ux,uy,4,fill=CORAL,op=0.8))
b.append(circ(px,py,R,stroke=INK,w=1.2,dash='4 3'))
b.append(circ(px,py,6,fill=AMBER,stroke='#fff',w=1.5)); b.append(t(px+8,py-10,'x',size=13,fill=AMBER))
b.append(line(px,py,px,30+20,c=AMBER,w=1.2,dash='2 3')); b.append(t(px+6,48,'pixel ray (depth from the G-buffer)',size=12,fill=AMBER))
b.append(line(px,py,px+R*0.92,py+R*0.39,c=INK)); b.append(t(px+R*0.55,py+R*0.42+14,'R','middle'))
# legend + kernel inset
lx=440
b.append(circ(lx,120,4,fill=TEAL)); b.append(t(lx+12,124,'within R, same side: weighted',size=12))
b.append(circ(lx,145,4,fill=INK,op=0.5)); b.append(t(lx+12,149,'beyond R: skipped',size=12))
b.append(circ(lx,170,4,fill=CORAL,op=0.8)); b.append(t(lx+12,174,'far face of a thin part: normals disagree',size=12))
ix,iy,iw,ih=lx,220,220,90
b.append(line(ix,iy+ih,ix+iw,iy+ih,c=INK)); b.append(line(ix,iy,ix,iy+ih,c=INK))
pts=[]
for k in range(41):
    r=k/40; w=(1-r)**4*(4*r+1); pts.append((ix+iw*r,iy+ih-ih*w))
b.append('<polyline points="'+' '.join(f'{x:.1f},{y:.1f}' for x,y in pts)+f'" fill="none" stroke="{TEAL}" stroke-width="2"/>')
b.append(t(ix,iy-8,'Wendland weight w(r) = (1 − r/R)⁴ (4r/R + 1)',size=12))
b.append(t(ix,iy+ih+16,'0',size=12)); b.append(t(ix+iw,iy+ih+16,'R','end',size=12))
b.append(t(40,370,'f(x) = Σ w·a / Σ w over the weighted surfels; zero total weight is a hole.',size=12))
save('Field lookup.svg',svg(W,H,''.join(b),'Field lookup'))
print('wrote', OUT)
