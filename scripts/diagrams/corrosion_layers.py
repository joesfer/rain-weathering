"""Draw how the corrosion layers and their colour develop over a century.

    python3 scripts/diagrams/corrosion_layers.py <data.json> [out_dir]

The data comes from scripts/export-corrosion-data.mts, which runs the real rules.
"""
import json, os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

series = json.load(open(sys.argv[1]))
out = (sys.argv[2] if len(sys.argv) > 2 else 'diagrams').rstrip('/') + '/'
os.makedirs(out, exist_ok=True)

INK = '#8a8a8a'
LINES = [('oxide', 'oxide', '#BA7517'), ('green', 'green patina', '#1D9E75'), ('soot', 'soot', '#7F77DD')]
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'copper-patina', 'font.family': 'sans-serif', 'font.size': 10,
                     'text.color': INK, 'axes.labelcolor': INK, 'xtick.color': INK, 'ytick.color': INK, 'axes.edgecolor': INK})
fig, axes = plt.subplots(2, 3, figsize=(9.6, 3.9), sharex=True, height_ratios=[6, 1], layout='constrained')
top = max(max(s[k]) for s in series for k, _, _ in LINES) * 1.08
for k, s in enumerate(series):
    a, strip = axes[0, k], axes[1, k]
    for key, label, colour in LINES:
        a.plot(s[key], color=colour, lw=2, label=label)
    a.set_title(f"{s['name']}\nwashing {s['washing']:.2f}", fontsize=10, color=INK)
    a.set_ylim(0, top)
    a.spines[['top', 'right']].set_visible(False)
    strip.imshow(np.array(s['colour'])[None, :, :], aspect='auto', extent=(0, 100, 0, 1))
    strip.set_yticks([])
    strip.set_xlabel('years')
axes[0, 0].set_ylabel('thickness, µm')
axes[1, 0].set_ylabel('colour')
axes[0, 2].legend(frameon=False, loc='upper right', labelcolor=INK)
fig.savefig(out + 'Corrosion layers over a century.svg', transparent=True, metadata={'Date': None})
print('wrote', out)
