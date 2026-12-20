"""Diagrams of uniform sampling of a triangle mesh surface
(SurfacePointStream in src/surfels/sampling.ts), on synthetic data.

    python3 scripts/diagrams/mesh_sampling.py <out_dir>

Writes 'Mesh sampling — Triangle by area CDF.svg', '— Square-root warp.svg',
'— Warp vs fold.svg' and '— Uniform vs low discrepancy.svg'. Needs numpy and
matplotlib.
"""
import math, sys, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon
plt.rcParams['svg.fonttype'] = 'none'
plt.rcParams['font.size'] = 10
plt.rcParams['svg.hashsalt'] = 'copper-patina'
OUT = sys.argv[1].rstrip('/') + '/'
os.makedirs(OUT, exist_ok=True)
COLS = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b']

# 1. Choosing a triangle by inverting the discrete CDF of areas
V = np.array([[0, 0], [2.2, 0.2], [3.6, 0], [0.4, 1.6], [1.9, 1.3], [3.3, 1.8]])
T = [(0, 1, 3), (1, 4, 3), (1, 2, 4), (2, 5, 4), (3, 4, 5)]
def cr(p, q): return p[0] * q[1] - p[1] * q[0]
area = np.array([0.5 * abs(cr(V[b] - V[a], V[c] - V[a])) for a, b, c in T])
cdf = np.cumsum(area) / area.sum()
fig, (ax, bx) = plt.subplots(1, 2, figsize=(11, 4.4), dpi=150, gridspec_kw=dict(width_ratios=[1, 1.15]))
for k, (a, b, c) in enumerate(T):
    ax.add_patch(Polygon(V[[a, b, c]], fc=COLS[k], alpha=0.35, ec='k', lw=1))
    ctr = V[[a, b, c]].mean(0)
    ax.text(*ctr, f't{k}\n{area[k]:.2f}', ha='center', va='center', fontsize=9)
ax.set_aspect('equal'); ax.axis('off'); ax.set_xlim(-0.2, 3.8); ax.set_ylim(-0.2, 2)
ax.set_title('A mesh: triangle index and area', loc='left', fontsize=10)
prev = 0
for k in range(len(T)):
    bx.bar(k, area[k] / area.sum(), color=COLS[k], alpha=0.35, width=0.9, edgecolor='k', lw=0.6)
    bx.plot([k - 0.5, k + 0.5], [cdf[k], cdf[k]], color='k', lw=2)
    if k: bx.plot([k - 0.5, k - 0.5], [cdf[k - 1], cdf[k]], color='k', lw=1, ls=':')
u = 0.62
k = int(np.searchsorted(cdf, u))
bx.axhline(u, color='#d62728', lw=1.4, ls='--')
bx.annotate('', xy=(k, 0.02), xytext=(k, u), arrowprops=dict(arrowstyle='->', color='#d62728', lw=1.4))
bx.text(-0.45, u + 0.025, f'u = {u}', color='#d62728')
bx.text(k + 0.08, 0.30, f'first k with\nCDF(k) ≥ u:\ntriangle t{k}', color='#d62728', fontsize=9)
bx.set_xticks(range(len(T))); bx.set_xticklabels([f't{i}' for i in range(len(T))])
bx.set_ylim(0, 1.05); bx.set_ylabel('probability (bars), CDF (steps)')
bx.set_title('Running sums of area form a step CDF; binary search inverts it', loc='left', fontsize=10)
plt.tight_layout(); plt.savefig(OUT + 'Mesh sampling — Triangle by area CDF.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# 2. A point in the triangle: the square-root warp, derived by inversion
fig, axs = plt.subplots(1, 3, figsize=(12, 4.2), dpi=150)
A, B, C = np.array([0, 0]), np.array([1, 0]), np.array([0.35, 0.9])
ax = axs[0]
ax.add_patch(Polygon([A, B, C], fc='#eeeeee', ec='k'))
for t in [0.25, 0.5, 0.75, 1.0]:
    P1 = A + t * (B - A); P2 = A + t * (C - A)
    ax.plot(*np.stack([P1, P2]).T, color='#1f77b4', lw=1.2)
    ax.text(*(P1 + 0.02 * np.array([1, -1]) - [0, 0.05]), f't={t}', fontsize=8, color='#1f77b4')
ax.text(*A - [0.06, 0.06], 'A'); ax.text(*B + [0.03, 0.02], 'B'); ax.text(*C + [0.0, 0.03], 'C')
ax.set_aspect('equal'); ax.axis('off'); ax.set_title('Segments at distance t from A:\nthe part of the triangle below t has area ∝ t²', loc='left', fontsize=9.5)
ax = axs[1]
t = np.linspace(0, 1, 200)
ax.plot(t, t ** 2, color='#1f77b4', lw=2)
uu = 0.36
ax.axhline(uu, color='#d62728', ls='--', lw=1.2); ax.plot([0.6, 0.6], [0, uu], color='#d62728', lw=1.2)
ax.annotate('', xy=(0.6, 0), xytext=(0.6, uu), arrowprops=dict(arrowstyle='->', color='#d62728'))
ax.text(0.03, uu + 0.03, 'u₁ = 0.36', color='#d62728'); ax.text(0.62, 0.05, 't = √u₁ = 0.6', color='#d62728')
ax.set_xlabel('t'); ax.set_ylabel('CDF F(t) = t²'); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.set_title('Invert F(t) = t² to pick the segment;\nthen u₂ picks a point along it, uniformly', loc='left', fontsize=9.5)
ax = axs[2]
rng = np.random.default_rng(1)
u1, u2 = rng.random(1500), rng.random(1500)
r = np.sqrt(u1)
pts = (1 - r)[:, None] * A + (r * (1 - u2))[:, None] * B + (r * u2)[:, None] * C
ax.add_patch(Polygon([A, B, C], fc='none', ec='k'))
ax.plot(pts[:, 0], pts[:, 1], '.', ms=2, color='#1f77b4')
ax.set_aspect('equal'); ax.axis('off')
ax.set_title('1,500 uniform random points (white noise):\nconstant density, not even spacing', loc='left', fontsize=9.5)
plt.tight_layout(); plt.savefig(OUT + 'Mesh sampling — Square-root warp.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# 3. Warp vs fold: what each does to a stratified square
n = 8
rng = np.random.default_rng(7)
jit = [((i + rng.random()) / n, (j + rng.random()) / n, i, j) for i in range(n) for j in range(n)]
fig, axs = plt.subplots(1, 3, figsize=(12, 4.2), dpi=150)
ax = axs[0]
for k in range(n + 1):
    ax.plot([k / n, k / n], [0, 1], color='#bbbbbb', lw=0.6); ax.plot([0, 1], [k / n, k / n], color='#bbbbbb', lw=0.6)
ax.plot([0, 1], [1, 0], color='#999999', lw=0.8, ls=':')
for a, b, i, j in jit:
    ax.plot(a, b, 'o', ms=3.5, color='#ff7f0e' if a + b > 1 else '#1f77b4')
ax.set_aspect('equal'); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.set_xlabel('u₁'); ax.set_ylabel('u₂')
ax.set_title('64 strata, one jittered sample each\n(orange: above the diagonal u₁+u₂ = 1)', loc='left', fontsize=9.5)
A2, B2, C2 = np.array([0., 0.]), np.array([1., 0.]), np.array([0., 1.])
def warp(a, b):
    r = math.sqrt(a); return (1 - r) * A2 + r * (1 - b) * B2 + r * b * C2
def fold(a, b):
    if a + b > 1: a, b = 1 - a, 1 - b
    return A2 + a * (B2 - A2) + b * (C2 - A2)
def mapped_line(f, pts):
    q = np.array([f(a, b) for a, b in pts]); out = [q[0]]
    for p0, p1 in zip(q[:-1], q[1:]):
        if np.hypot(*(p1 - p0)) > 0.05: out.append([np.nan, np.nan])
        out.append(p1)
    return np.array(out)
s_ = np.linspace(0, 1, 400)
for ax, f, title in [(axs[1], warp, 'Square-root warp: continuous and one-to-one;\none sample per (stretched) cell'),
                     (axs[2], fold, 'Fold: the upper half lands on the lower half;\ntwo samples per cell, 32 strata left')]:
    for k in range(n + 1):
        for line in ([(k / n, t) for t in s_], [(t, k / n) for t in s_]):
            q = mapped_line(f, line); ax.plot(q[:, 0], q[:, 1], color='#bbbbbb', lw=0.6)
    for a, b, i, j in jit:
        p = f(a, b)
        ax.plot(*p, 'o', ms=3.5, color='#ff7f0e' if (f is fold and a + b > 1) else '#1f77b4')
    ax.add_patch(Polygon([A2, B2, C2], fc='none', ec='k'))
    ax.set_aspect('equal'); ax.axis('off'); ax.set_xlim(-0.02, 1.02); ax.set_ylim(-0.02, 1.02)
    ax.set_title(title, loc='left', fontsize=9.5)
plt.tight_layout(); plt.savefig(OUT + 'Mesh sampling — Warp vs fold.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()

# 4. Uniform random points versus a low-discrepancy set
def radical_inverse2(i, scramble):
    """Base-2 radical inverse of i with its digits XOR-scrambled (random digit scrambling)."""
    i = np.asarray(i, dtype=np.uint64)
    r = np.zeros_like(i)
    for b in range(32):
        r |= ((i >> np.uint64(b)) & np.uint64(1)) << np.uint64(31 - b)
    return ((r ^ np.uint64(scramble)) & np.uint64(0xFFFFFFFF)).astype(np.float64) / 2.0 ** 32
N, k = 256, 4
rng = np.random.default_rng(3)
white = rng.random((N, 2))
idx = np.arange(N)
# Scrambled Hammersley: (i/N, radical inverse of i). XOR-scrambling the digits keeps
# it a (0,8,2)-net in base 2, so every 1/16-by-1/16 box holds exactly one point.
sx, sy = (int(v) for v in rng.integers(0, 2 ** 32, size=2))
lds = np.stack([((idx ^ (sx & (N - 1))) + 0.5) / N, radical_inverse2(idx, sy)], axis=1)
def counts(p): return np.histogram2d(p[:, 0], p[:, 1], bins=k, range=[[0, 1], [0, 1]])[0]
fig, axs = plt.subplots(1, 2, figsize=(9, 4.8), dpi=150)
for ax, p, t in [(axs[0], white, 'Independent uniform random (white noise)'),
                 (axs[1], lds, 'Low-discrepancy (scrambled Hammersley)')]:
    c = counts(p)
    for i in range(1, k):
        ax.axhline(i / k, color='#cccccc', lw=0.7); ax.axvline(i / k, color='#cccccc', lw=0.7)
    ax.plot(p[:, 0], p[:, 1], '.', ms=4, color='#1f77b4')
    ax.set_aspect('equal'); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.set_xticks([]); ax.set_yticks([])
    lab = f'exactly {int(c.min())} per cell' if c.min() == c.max() else f'{int(c.min())} to {int(c.max())} per cell (expected {N // k // k})'
    ax.set_title(f'{t}\n{N} points; {lab}', loc='left', fontsize=9.5)
plt.tight_layout(); plt.savefig(OUT + 'Mesh sampling — Uniform vs low discrepancy.svg', bbox_inches='tight', metadata={'Date': None}); plt.close()
print('wrote', OUT, counts(white).min(), counts(white).max(), counts(lds).min(), counts(lds).max())
