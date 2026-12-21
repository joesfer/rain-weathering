"""Diagrams of the sparse hash grid that finds surfel neighbours
(src/surfels/spatialGrid.ts), on synthetic points.

    python3 scripts/diagrams/hash_grid.py <out_dir>

Writes 'Sparse hash grid — Position to cell.svg', '— Cell to key.svg' and
'— Sparse storage.svg'. Needs numpy and matplotlib.
"""
import math, sys, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Circle
plt.rcParams['svg.fonttype'] = 'none'
plt.rcParams['font.size'] = 10
plt.rcParams['svg.hashsalt'] = 'copper-patina'
OUT = sys.argv[1].rstrip('/') + '/'
os.makedirs(OUT, exist_ok=True)
BLUE, ORANGE, GREY, RED, GREEN = '#1f5fbf', '#e08a00', '#9a9a9a', '#d62728', '#2ca02c'
rng = np.random.default_rng(4)
h = 1.0

def poisson(n_try, r, lo, hi):
    pts = []
    for _ in range(n_try):
        p = rng.uniform(lo, hi, 2)
        if all(np.hypot(*(p - q)) >= r for q in pts):
            pts.append(p)
    return np.array(pts)

def grid(ax, x0, x1, y0, y1, **kw):
    for k in range(math.floor(x0), math.ceil(x1) + 1):
        ax.plot([k, k], [y0, y1], color='#c8c8c8', lw=0.8, zorder=1, **kw)
    for k in range(math.floor(y0), math.ceil(y1) + 1):
        ax.plot([x0, x1], [k, k], color='#c8c8c8', lw=0.8, zorder=1, **kw)

# 1. From a position to integer cell coordinates
fig, ax = plt.subplots(figsize=(7.5, 6), dpi=150)
x0, x1, y0, y1 = -3, 3, -2.5, 2.5
grid(ax, x0, x1, y0, y1)
ax.axhline(0, color='k', lw=1); ax.axvline(0, color='k', lw=1)
for ix in range(-3, 3):
    ax.text(ix + 0.5, y0 + 0.12, f'ix = {ix}', ha='center', fontsize=8, color='#555')
for iy in range(-2, 2):
    ax.text(x0 + 0.06, iy + 0.2, f'iy = {iy}', va='center', fontsize=8, color='#555')
p = np.array([-1.35, 0.62])
ax.add_patch(Rectangle((-2, 0), 1, 1, fc='#fff1d6', ec=ORANGE, lw=1.8, zorder=1.5))
ax.plot(*p, 'o', color=BLUE, ms=8, zorder=4)
ax.annotate('p = (−1.35, 0.62)\ncell = (⌊−1.35⌋, ⌊0.62⌋) = (−2, 0)', p, xytext=(-1.6, 1.6), fontsize=9,
            arrowprops=dict(arrowstyle='->', color=BLUE), color=BLUE, zorder=5)
q = np.array([-0.4, -0.7])
ax.add_patch(Rectangle((-1, -1), 1, 1, fc='#fde3e3', ec=RED, lw=1.8, zorder=1.5))
ax.plot(*q, 'o', color=RED, ms=8, zorder=4)
ax.annotate('q = (−0.4, −0.7) → cell (−1, −1) with floor.\nTruncation would give (0, 0), the same cell as\npoints at (+0.4, +0.7): cells −1 and 0 merge,\nand the cell at the origin is twice as wide.', q,
            xytext=(0.15, -2.2), fontsize=8.5, arrowprops=dict(arrowstyle='->', color=RED), color=RED, zorder=5)
ax.set_xlim(x0, x1); ax.set_ylim(y0, y1); ax.set_aspect('equal'); ax.set_xticks([]); ax.set_yticks([])
ax.set_title('1. Position to cell: divide by the cell size h and round down (here h = 1)', loc='left', fontsize=10)
plt.savefig(OUT + 'Sparse hash grid — Position to cell.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# 2. Cell coordinates to one integer key (2D, tiny range so the numbers fit)
R, S = 4, 8  # cells -4..3 per axis; S = 2R values per axis
fig, ax = plt.subplots(figsize=(7.5, 6.6), dpi=150)
for ix in range(-R, R):
    for iy in range(-R, R):
        key = (ix + R) * S + (iy + R)
        fc = '#fff1d6' if (ix, iy) == (-2, 0) else 'white'
        ax.add_patch(Rectangle((ix, iy), 1, 1, fc=fc, ec='#c8c8c8', lw=0.8))
        ax.text(ix + 0.5, iy + 0.5, str(key), ha='center', va='center', fontsize=8.5, color='#333')
for ix in range(-R, R):
    ax.text(ix + 0.5, -R - 0.35, str(ix), ha='center', fontsize=8, color='#555')
for iy in range(-R, R):
    ax.text(-R - 0.35, iy + 0.5, str(iy), va='center', ha='center', fontsize=8, color='#555')
ax.text(0, -R - 0.85, 'ix', ha='center', fontsize=9); ax.text(-R - 0.85, 0, 'iy', va='center', ha='center', fontsize=9)
ax.text(R + 0.3, 1.4, 'key = (ix + R)·S + (iy + R)\n\nR = 4: shift so every\ncoordinate is ≥ 0\nS = 2R = 8 values per axis\n\ncell (−2, 0):\n(−2 + 4)·8 + (0 + 4) = 20\n\nEvery cell gets a different\nkey: a mixed-radix number\nwith one digit per axis.', fontsize=9, va='center')
ax.set_xlim(-R - 1.1, R + 3.6); ax.set_ylim(-R - 1.1, R + 0.2); ax.set_aspect('equal'); ax.axis('off')
ax.set_title('2. Cell to key: offset each coordinate, then read the coordinates as digits of one number', loc='left', fontsize=10)
plt.savefig(OUT + 'Sparse hash grid — Cell to key.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# 3. Sparse storage: points on a curve, only occupied cells exist
t = np.linspace(0, 2 * math.pi, 4000)
curve = np.stack([5 + 3.3 * np.cos(t) + 0.5 * np.cos(3 * t), 4 + 2.6 * np.sin(t)], 1)
# Poisson-disk along the curve
pts = []
for c in curve[rng.permutation(len(curve))]:
    if all(np.hypot(*(c - q)) >= 0.55 for q in pts):
        pts.append(c)
pts = np.array(pts)
cells = {}
for i, (x, y) in enumerate(pts):
    cells.setdefault((math.floor(x), math.floor(y)), []).append(i)
fig = plt.figure(figsize=(10, 5.6), dpi=150)
ax = fig.add_axes([0.02, 0.05, 0.6, 0.85])
grid(ax, 0, 10, 0, 8)
for (ix, iy) in cells:
    ax.add_patch(Rectangle((ix, iy), 1, 1, fc='#e6eefb', ec='none', zorder=0.5))
ax.plot(curve[:, 0], curve[:, 1], color='#bbbbbb', lw=1, zorder=2)
ax.plot(pts[:, 0], pts[:, 1], 'o', color=BLUE, ms=4, zorder=3)
qi = int(np.argmin(np.hypot(pts[:, 0] - 8.2, pts[:, 1] - 4.6)))
qp = pts[qi]; qc = (math.floor(qp[0]), math.floor(qp[1]))
ax.add_patch(Rectangle((qc[0] - 1, qc[1] - 1), 3, 3, fill=False, ec=ORANGE, lw=2, zorder=4))
ax.add_patch(Circle(qp, 1.0, fill=False, ec=ORANGE, ls='--', lw=1.2, zorder=4))
ax.plot(*qp, '*', color='k', ms=11, zorder=5)
ax.set_xlim(0, 10); ax.set_ylim(0, 8); ax.set_aspect('equal'); ax.set_xticks([]); ax.set_yticks([])
ax.set_title(f'3. Sparse storage: {len(cells)} of 80 cells hold a point, and only those exist', loc='left', fontsize=10)
ax2 = fig.add_axes([0.64, 0.05, 0.35, 0.85]); ax2.axis('off')
lines = ['Map: key → point indices', '']
for (ix, iy), idx in sorted(cells.items())[:12]:
    lines.append(f'({ix:>2},{iy:>2})  →  key {(ix + 16) * 32 + (iy + 16):>4}  →  {idx}')
lines += ['…', '', 'Empty cells have no entry.', 'A lookup of an empty cell', 'returns undefined.', '',
          'Query (orange): the point\'s cell', 'and its 8 neighbours = 9 Map', 'lookups, here with R = 16, S = 32.']
ax2.text(0, 1, '\n'.join(lines), va='top', family='monospace', fontsize=8.5)
plt.savefig(OUT + 'Sparse hash grid — Sparse storage.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()
print('wrote', OUT)
