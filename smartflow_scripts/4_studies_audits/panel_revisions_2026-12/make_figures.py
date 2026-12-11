"""Manuscript figures for panel revisions M2 and C2, drawn only from the study CSVs in this folder.

  m2_seasonal_peaks/03_month_year.csv            -> m2_seasonal_peaks/fig_month_year.png   (Figure 4.2.8B)
  c2_exposure_rates/30_exposure_rates_with_ci.csv -> c2_exposure_rates/fig_rate_by_stretch.png (Figure 4.2.11D)

usage: python make_figures.py   (matplotlib, pandas)
"""
from pathlib import Path

import matplotlib
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

HERE = Path(__file__).parent
TEXT, TEXT2, GRID = "#191919", "#666666", "#e5e5e5"
SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]  # categorical slots 1-5, in fixed order
MARKERS = ["o", "s", "^", "D", "v"]

plt.rcParams.update({
    "font.family": "Arial", "font.size": 9, "axes.edgecolor": GRID, "axes.labelcolor": TEXT2,
    "xtick.color": TEXT2, "ytick.color": TEXT2, "axes.spines.top": False, "axes.spines.right": False,
})


def recessive(ax):
    ax.grid(axis="y", color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(length=0)
    ax.spines["left"].set_visible(False)


def month_year():
    df = pd.read_csv(HERE / "m2_seasonal_peaks/03_month_year.csv")
    fig, ax = plt.subplots(figsize=(6.0, 3.4), dpi=300)
    for k, (year, g) in enumerate(df.groupby("year")):
        g = g.sort_values("month")
        ax.plot(g["month"], g["avg_daily"] / 1000, color=SERIES[k], linewidth=2, marker=MARKERS[k],
                markersize=4.5, markeredgecolor="white", markeredgewidth=0.8,
                label=f"{year}" + (" (to 24 May)" if year == 2026 else ""))
    ax.set_xticks(range(1, 13))
    ax.set_xticklabels(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
    ax.set_xlim(0.6, 12.4)
    ax.set_ylabel("Average daily entries (thousands)")
    recessive(ax)
    ax.legend(frameon=False, ncol=5, loc="upper left", bbox_to_anchor=(0, 1.13), fontsize=8, handlelength=1.6,
              columnspacing=1.2, labelcolor=TEXT)
    fig.tight_layout()
    out = HERE / "m2_seasonal_peaks/fig_month_year.png"
    fig.savefig(out, facecolor="white")
    print("wrote", out)


def rate_by_stretch():
    df = pd.read_csv(HERE / "c2_exposure_rates/30_exposure_rates_with_ci.csv")
    bins = df[(df["level"] == "bin") & (df["direction"] == "Both")].copy()
    bins["bin"] = bins["bin"].astype(int)
    usable = bins[bins["exposure_usable"].astype(str).str.lower() == "true"].sort_values("bin").reset_index(drop=True)
    corridor = df[(df["level"] == "corridor") & (df["direction"] == "Both")]["rate_per_100m_vkm"].iloc[0]

    def label(b, length):
        return f"{b}–{b + int(round(length)) - 1}" if b == 12 else f"{b}–{b + 4}"

    usable["lab"] = [label(b, l) for b, l in zip(usable["bin"], usable["length_km"])]
    x = range(len(usable))
    fig, ax = plt.subplots(figsize=(6.0, 3.4), dpi=300)

    # section bands
    for sec in ["South", "Middle", "North"]:
        idx = usable.index[usable["section"] == sec]
        if sec == "Middle":
            ax.axvspan(idx.min() - 0.5, idx.max() + 0.5, color="#f5f5f5", zorder=0, linewidth=0)
        ax.text((idx.min() + idx.max()) / 2, 1.0, sec, transform=ax.get_xaxis_transform(), ha="center", va="bottom",
                fontsize=8.5, color=TEXT, fontweight="bold")

    ax.bar(x, usable["rate_per_100m_vkm"], width=0.62, color=SERIES[0], zorder=2)
    ax.errorbar(x, usable["rate_per_100m_vkm"],
                yerr=[usable["rate_per_100m_vkm"] - usable["ci95_lo"], usable["ci95_hi"] - usable["rate_per_100m_vkm"]],
                fmt="none", ecolor=TEXT, elinewidth=0.9, capsize=2.5, zorder=3)
    ax.axhline(corridor, color=TEXT2, linewidth=1, linestyle=(0, (4, 3)), zorder=1)
    # the reference line is named in a one-line legend in the empty space above the Middle bars
    from matplotlib.lines import Line2D
    ax.legend(handles=[Line2D([], [], color=TEXT2, linewidth=1, linestyle=(0, (4, 3)))],
              labels=[f"Corridor average, {corridor:.1f}"], loc="upper center", bbox_to_anchor=(0.5, 0.94),
              frameon=False, fontsize=7.5, labelcolor=TEXT2, handlelength=2.4)
    for i in usable["rate_per_100m_vkm"].nlargest(2).index:
        r = usable.loc[i]
        ax.text(i, r["ci95_hi"] + 6, f"{r['rate_per_100m_vkm']:.1f}", ha="center", va="bottom", fontsize=7.5, color=TEXT)

    ax.set_xticks(list(x))
    ax.set_xticklabels(usable["lab"], rotation=45, ha="right", fontsize=7.5)
    ax.set_xlabel("Stretch (km post), both directions")
    ax.set_ylabel("Crashes per 100 million vehicle-km")
    ax.set_xlim(-0.6, len(usable) - 0.4)
    recessive(ax)
    fig.tight_layout()
    out = HERE / "c2_exposure_rates/fig_rate_by_stretch.png"
    fig.savefig(out, facecolor="white")
    print("wrote", out)


if __name__ == "__main__":
    month_year()
    rate_by_stretch()
