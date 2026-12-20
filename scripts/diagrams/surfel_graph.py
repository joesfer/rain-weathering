"""Diagrams of the surfel neighbour graph and flow graph, drawn from the real
cantilever data that scripts/export-diagram-data.mts writes.

    python3 scripts/diagrams/surfel_graph.py <data.json> <out_dir>

Writes 'Neighbour grid lookup.svg', 'Flow links across creases and thin parts.svg'
and 'Directed flow graph.svg'. Needs numpy and matplotlib.
"""
import itertools, json, math, os, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch
from mpl_toolkits.mplot3d.art3d import Poly3DCollection, Line3DCollection
plt.rcParams['svg.fonttype'] = 'none'
plt.rcParams['svg.hashsalt'] = 'copper-patina'

D = json.load(open(sys.argv[1]))
OUT = sys.argv[2].rstrip('/') + '/'
os.makedirs(OUT, exist_ok=True)
s = D['spacing']; R = 2 * s
P = np.array(D['P']).reshape(-1, 3); N = np.array(D['N']).reshape(-1, 3)
no, ni = np.array(D['no']), np.array(D['ni'])
fo, fi = np.array(D['fo']), np.array(D['fi'])
go, gt, gf = np.array(D['go']), np.array(D['gt']), np.array(D['gf'])
nbrs = lambda o, idx, i: idx[o[i]:o[i + 1]]

# ---------- 1. Neighbour grid lookup in 3D, at the slab's top edge ----------
target = np.array([0.725, 1.6, 0.32])
q = np.argmin(np.linalg.norm(P - target, axis=1))
qc = np.floor(P[q] / R).astype(int)
cell = np.floor(P / R).astype(int)
inblock = np.where(np.all(np.abs(cell - qc) <= 1, axis=1))[0]
nb = set(nbrs(no, ni, q).tolist())
crease = set(nbrs(fo, fi, q).tolist()) - nb
fig = plt.figure(figsize=(9, 8), dpi=160)
ax = fig.add_subplot(projection='3d')
def cube(o):
    x, y, z = o * R
    v = np.array(list(itertools.product([x, x + R], [y, y + R], [z, z + R])))
    faces = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]
    return [v[f] for f in faces]
occ = set(map(tuple, cell[inblock]))
rej_d = [j for j in inblock if j != q and j not in nb and j not in crease and np.linalg.norm(P[j] - P[q]) >= R]
rej_n = [j for j in inblock if j != q and j not in nb and np.linalg.norm(P[j] - P[q]) < R]
nbl = sorted(nb)
lo = (qc - 1) * R; hi = (qc + 2) * R
fig.clf(); ax = fig.add_subplot(projection='3d')
def S(a): a = np.atleast_2d(a); return a[:, 0], a[:, 2], a[:, 1]
edges2 = []; 
for d in itertools.product([-1, 0, 1], repeat=3):
    c = qc + np.array(d)
    fs = [[(p[0], p[2], p[1]) for p in f] for f in cube(c)]
    if tuple(c) in occ:
        ax.add_collection3d(Poly3DCollection(fs, facecolor='#e08a00', alpha=0.025, edgecolor='#e08a00', linewidth=0.8))
    else:
        for f in fs: edges2 += [[f[k], f[(k + 1) % 4]] for k in range(4)]
ax.add_collection3d(Line3DCollection(edges2, colors='#bbbbbb', linewidths=0.5, linestyles=':'))
xa, xb, za, zb = lo[0], hi[0], lo[2], hi[2]
slab_top = [(xa, za, 1.6), (0.75, za, 1.6), (0.75, zb, 1.6), (xa, zb, 1.6)]
slab_side = [(0.75, za, 1.6), (0.75, zb, 1.6), (0.75, zb, max(lo[1], 1.5)), (0.75, za, max(lo[1], 1.5))]
ax.add_collection3d(Poly3DCollection([slab_top], facecolor='#7f7f7f', alpha=0.18, edgecolor='none'))
ax.add_collection3d(Poly3DCollection([slab_side], facecolor='#4f4f4f', alpha=0.25, edgecolor='none'))
ax.plot([0.75, 0.75], [za, zb], [1.6, 1.6], color='k', lw=1.2)
ax.text(xa + 0.02, zb - 0.02, 1.605, 'slab top face', fontsize=8)
ax.text(0.755, za + 0.02, 1.53, 'slab side face', fontsize=8)
ax.scatter(*S(P[rej_d]), s=14, c='#e08a00', depthshade=False, label=f'candidates beyond 2 spacings ({len(rej_d)})')
ax.scatter(*S(P[rej_n]), s=24, c='#2ca02c', depthshade=False, label=f'within 2 spacings but normals 90° apart: the side face ({len(rej_n)})')
for j in nbl: ax.plot(*S(np.stack([P[q], P[j]])), color='#1f5fbf', lw=1.6)
ax.scatter(*S(P[nbl]), s=28, c='#1f5fbf', depthshade=False, label=f'neighbours on the top face ({len(nbl)})')
ax.scatter(*S(P[[q]]), s=130, c='k', marker='*', depthshade=False, label='query surfel, at the slab\'s top edge')
ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[2], hi[2]); ax.set_zlim(lo[1], hi[1])
ax.set_box_aspect((1, 1, 1)); ax.view_init(elev=22, azim=-58)
ax.set_xlabel('x'); ax.set_ylabel('z'); ax.set_zlabel('y (up)')
ax.set_xticklabels([]); ax.set_yticklabels([]); ax.set_zticklabels([])
occN = len(occ)
ax.set_title(f'Grid lookup in 3D: the query scans its cell and the 26 around it (a 3×3×3 block of cubes, 2 spacings wide)\n'
             f'Surfels are a 3D point cloud; only cells holding a surfel exist ({occN} of these 27, shaded). {len(inblock) - 1} candidates, {len(nbl)} neighbours.',
             fontsize=9, loc='left')
ax.legend(loc='upper center', bbox_to_anchor=(0.5, 0.02), fontsize=8, frameon=False, ncol=1)
plt.savefig(OUT + 'Neighbour grid lookup.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# ---------- 2. Which links survive: same side, crease, thin part ----------
ang = math.radians(30)
d = np.array([math.cos(ang), -math.sin(ang)])          # down the slope in xy
lowEdge = np.array([3, 0.75]) + d * 1.0
rel = P[:, [0, 1]] - lowEdge
along = rel @ d
sl = np.where((np.abs(P[:, 2]) < 0.06) & (along > -0.32) & (along < 0.08) & (P[:, 0] > 2.5))[0]
fig, ax = plt.subplots(figsize=(8.5, 6), dpi=160)
mesh_top = [lowEdge - d * 0.4 + np.array([-math.sin(ang), -math.cos(ang)]) * -0.025, lowEdge + np.array([-math.sin(ang), -math.cos(ang)]) * -0.025]
nrm = np.array([math.sin(ang), math.cos(ang)])
corners = [lowEdge - d * 0.4 + nrm * 0.025, lowEdge + nrm * 0.025, lowEdge - nrm * 0.025, lowEdge - d * 0.4 - nrm * 0.025]
ax.add_patch(plt.Polygon(corners, closed=False, fill=False, ec='#444', lw=1))
ax.add_patch(plt.Polygon(corners, closed=True, fc='#eeeeee', ec='none', zorder=0))
same, crease, thin = [], [], []
sls = set(sl.tolist())
for i in sl:
    ss = set(nbrs(no, ni, i).tolist()); ff = set(nbrs(fo, fi, i).tolist())
    for j in sl:
        if j <= i: continue
        dist = np.linalg.norm(P[i] - P[j])
        if dist >= R: continue
        if j in ss: same.append((i, j))
        elif j in ff: crease.append((i, j))
        else: thin.append((i, j))
def draw(pairs, **kw):
    for n_, (i, j) in enumerate(pairs):
        ax.plot([P[i, 0], P[j, 0]], [P[i, 1], P[j, 1]], label=kw.pop('label', None) if n_ == 0 else None, **kw)
draw(same, color='#1f5fbf', lw=2.2, alpha=0.9, zorder=2, label=f'neighbour graph link ({len(same)}): normals within 60°  [cached]')
draw(crease, color='#2ca02c', lw=1.6, label=f'crease link ({len(crease)}): added for flow, normals 60–120° apart  [built on load]')
draw(thin, color='#d62728', lw=1.0, ls=':', label=f'rejected ({len(thin)}): normals >120° apart and each behind the other = two faces of a thin part')
ax.scatter(P[sl, 0], P[sl, 1], s=16, c='k', zorder=4)
for i in sl[::1]:
    ax.arrow(P[i, 0], P[i, 1], N[i, 0] * 0.025, N[i, 1] * 0.025, head_width=0.006, color='#888', lw=0.5, zorder=3, length_includes_head=True)
ax.set_aspect('equal'); ax.set_xticks([]); ax.set_yticks([])
ax.set_title('Which links survive, at the lower edge of the 30° incline (a plate 1 spacing thick)\n'
             'Side view of a slice 2.4 spacings deep; every pair drawn is closer than 2 spacings. Grey ticks are surfel normals.',
             fontsize=9.5, loc='left')
ax.legend(loc='lower center', bbox_to_anchor=(0.5, -0.25), fontsize=8, frameon=False)
plt.tight_layout(); plt.savefig(OUT + 'Flow links across creases and thin parts.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# ---------- 3. Directed flow graph on the incline top ----------
up = np.array([math.sin(ang), math.cos(ang), 0])
dd = np.array([math.cos(ang), -math.sin(ang), 0])
topI = np.where(N @ up > 0.9999)[0]
a = (P[topI] - np.array([3, 0.75, 0])) @ dd
patch = topI[(a > -0.25) & (a < 0.25) & (np.abs(P[topI, 2]) < 0.2)]
uv = lambda i: np.array([(P[i] - np.array([3, 0.75, 0])) @ dd, P[i, 2]])
fig, ax = plt.subplots(figsize=(8.5, 7.2), dpi=160)
hy = P[patch, 1]
sc = ax.scatter([uv(i)[1] for i in patch], [-uv(i)[0] for i in patch], c=hy, cmap='viridis', s=40, zorder=4)
ps = set(patch.tolist())
for i in patch:
    for k in range(go[i], go[i + 1]):
        j = gt[k]
        if j not in ps: continue
        p0, p1 = uv(i), uv(j)
        f = gf[k]
        if f < 0.02: continue
        ax.add_patch(FancyArrowPatch((p0[1], -p0[0]), (p1[1], -p1[0]), arrowstyle='-|>', mutation_scale=6 + 8 * f,
                                     lw=0.4 + 3.2 * f, color='#c0392b', alpha=0.35 + 0.65 * f, shrinkA=4, shrinkB=4, zorder=3))
    for j in nbrs(no, ni, i):
        if j in ps and j > i:
            p0, p1 = uv(i), uv(j)
            ax.plot([p0[1], p1[1]], [-p0[0], -p1[0]], color='#dddddd', lw=0.6, zorder=1)
plt.colorbar(sc, ax=ax, label='height y', shrink=0.8)
ax.annotate('', xy=(0.215, -0.24), xytext=(0.215, -0.1), arrowprops=dict(arrowstyle='->', lw=1.5))
ax.text(0.205, -0.17, 'downhill', rotation=90, ha='right', va='center', fontsize=8)
ax.set_aspect('equal'); ax.set_xticks([]); ax.set_yticks([])
ax.set_xlim(-0.23, 0.23)
ax.set_title('From undirected links (grey) to the directed flow graph (red), rebuilt on every routing or threshold change\n'
             'Each surfel keeps only links to neighbours with a lower water surface and splits its water by (tan β)^p; arrow width = share.\n'
             'On this 30° face p ≈ 6, so most water takes the one or two steepest links. The water surface never rises along an edge, so one sweep routes it.',
             fontsize=9, loc='left')
plt.tight_layout(); plt.savefig(OUT + 'Directed flow graph.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()
print('wrote', OUT)
