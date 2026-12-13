"""Minimal UML 2.5 activity-diagram renderer (matplotlib).

Spec:
  title: str
  lanes: [str]                      vertical partitions, left to right
  lane_w: float                     width of each partition (units)
  nodes: {id: dict(t=type, lane=i, row=r, label=str, dx=0.0)}
     types: initial, final, flowfinal, action, decision, merge, fork, join, object, datastore, accept
  edges: [dict(s=id, d=id, g=guard, via=[(x,y)...] optional absolute waypoints, sp='b'|'r'|'l'|'t', dp=...)]
Coordinates: x = lane*lane_w + lane_w/2 + dx ; y = header + row*ROW (downwards).
"""
import textwrap
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Rectangle, Circle, Polygon

ROW = 1.15
HEAD = 0.9
AW, AH = 2.3, 0.72        # action box
DS = 0.36                 # decision half-diagonal
BARW, BARH = 1.6, 0.09
INK = "#1d2433"
FILL = "#ffffff"
LANEFILL = ["#f5f8ff", "#fbf7ff", "#f4fbf7", "#fffaf1", "#f7f7f9"]
FS = 8.2


def _pos(spec, n):
    lw = spec["lane_w"]
    return n["lane"] * lw + lw / 2 + n.get("dx", 0.0), HEAD + 0.55 + n["row"] * ROW


def _half(n):
    t = n["t"]
    if t in ("action", "object", "datastore", "accept"):
        w = n.get("w", AW)
        return w / 2, n.get("h", AH) / 2
    if t in ("decision", "merge"):
        return DS, DS
    if t in ("fork", "join"):
        return n.get("w", BARW) / 2, BARH / 2
    return 0.17, 0.17


def _port(spec, n, side):
    x, y = _pos(spec, n)
    hw, hh = _half(n)
    return {"b": (x, y + hh), "t": (x, y - hh), "l": (x - hw, y), "r": (x + hw, y)}[side]


def stack(parts, out, gap=60):
    """Several activities in one figure, one under the other (each with its own frame)."""
    from PIL import Image
    ims = [Image.open(p).convert("RGB") for p in parts]
    W = max(i.size[0] for i in ims)
    H = sum(i.size[1] for i in ims) + gap * (len(ims) - 1)
    c = Image.new("RGB", (W, H), "white")
    y = 0
    for i in ims:
        c.paste(i, ((W - i.size[0]) // 2, y))
        y += i.size[1] + gap
    c.save(out)


def draw(spec, out):
    lanes = spec["lanes"]
    lw = spec["lane_w"]
    rows = max(n["row"] for n in spec["nodes"].values())
    W = lw * len(lanes)
    H = HEAD + 0.55 + rows * ROW + 1.0
    fig = plt.figure(figsize=(W * 0.95, H * 0.95), dpi=220)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(-0.05, W + 0.05)
    ax.set_ylim(H + 0.05, -0.05)
    ax.axis("off")
    plt.rcParams["font.family"] = "Arial"

    # frame + title (UML diagram frame: "act <name>")
    ax.add_patch(Rectangle((0, 0), W, H, fill=False, lw=1.1, ec=INK))
    tag = f"act {spec['title']}"
    tw = 0.11 * len(tag) + 0.4
    ax.add_patch(Polygon([(0, 0), (tw, 0), (tw, 0.28), (tw - 0.18, 0.46), (0, 0.46)], closed=True, fc="#eef2fb", ec=INK, lw=1))
    ax.text(0.15, 0.23, tag, fontsize=FS + 0.6, va="center", ha="left", color=INK, fontweight="bold")

    # partitions
    for i, name in enumerate(lanes):
        x0 = i * lw
        ax.add_patch(Rectangle((x0, 0.46), lw, H - 0.46, fc=LANEFILL[i % len(LANEFILL)], ec=INK, lw=0.9))
        ax.add_patch(Rectangle((x0, 0.46), lw, HEAD - 0.46 + 0.1, fc="#e9edf6", ec=INK, lw=0.9))
        ax.text(x0 + lw / 2, (0.46 + HEAD + 0.1) / 2, name, fontsize=FS + 0.8, ha="center", va="center", color=INK, fontweight="bold", wrap=True)

    # edges first
    for e in spec["edges"]:
        s, d = spec["nodes"][e["s"]], spec["nodes"][e["d"]]
        sp = e.get("sp", "b")
        dp = e.get("dp", "t")
        p0 = _port(spec, s, sp)
        p1 = _port(spec, d, dp)
        pts = [p0]
        if e.get("via"):
            via = list(e["via"])
            # Orthogonal in and out: a corner where the first or last waypoint is not aligned with the port.
            v = via[0]
            if abs(v[0] - p0[0]) > 1e-6 and abs(v[1] - p0[1]) > 1e-6:
                via.insert(0, (p0[0], v[1]) if sp in ("b", "t") else (v[0], p0[1]))
            v = via[-1]
            if abs(v[0] - p1[0]) > 1e-6 and abs(v[1] - p1[1]) > 1e-6:
                via.append((p1[0], v[1]) if dp in ("t", "b") else (v[0], p1[1]))
            pts += via
        else:
            if sp in ("b", "t") and dp in ("t", "b"):
                if abs(p0[0] - p1[0]) > 1e-6:
                    my = e.get("my", (p0[1] + p1[1]) / 2)
                    pts += [(p0[0], my), (p1[0], my)]
            elif sp in ("l", "r") and dp in ("l", "r"):
                if abs(p0[1] - p1[1]) > 1e-6:
                    mx = e.get("mx", (p0[0] + p1[0]) / 2)
                    pts += [(mx, p0[1]), (mx, p1[1])]
            elif sp in ("l", "r") and dp in ("t", "b"):
                pts += [(p1[0], p0[1])]
            elif sp in ("b", "t") and dp in ("l", "r"):
                pts += [(p0[0], p1[1])]
        pts.append(p1)
        xs, ys = zip(*pts)
        ax.plot(xs, ys, color=INK, lw=1.0, solid_joinstyle="miter", zorder=2)
        # open arrowhead
        (xa, ya), (xb, yb) = pts[-2], pts[-1]
        import math
        ang = math.atan2(yb - ya, xb - xa)
        L, A = 0.16, 0.42
        for sgn in (-1, 1):
            ax.plot([xb, xb - L * math.cos(ang + sgn * A)], [yb, yb - L * math.sin(ang + sgn * A)], color=INK, lw=1.0, zorder=2)
        if e.get("g"):
            gx, gy = e.get("gpos", (pts[0][0] + 0.06, pts[0][1] + 0.2) if sp == "b" else (pts[0][0] + 0.08, pts[0][1] - 0.1))
            ax.text(gx, gy, f"[{e['g']}]", fontsize=FS - 0.6, color="#3a4458", ha=e.get("gha", "left"), va="center", zorder=4,
                    bbox=dict(fc="white", ec="none", pad=0.4, alpha=0.85))

    # nodes
    for nid, n in spec["nodes"].items():
        x, y = _pos(spec, n)
        t = n["t"]
        hw, hh = _half(n)
        lab = n.get("label", "").replace("CO₂", "CO$_2$")
        if t == "initial":
            ax.add_patch(Circle((x, y), 0.16, fc=INK, ec=INK, zorder=3))
        elif t == "final":
            ax.add_patch(Circle((x, y), 0.19, fc="white", ec=INK, lw=1.3, zorder=3))
            ax.add_patch(Circle((x, y), 0.11, fc=INK, ec=INK, zorder=4))
        elif t == "flowfinal":
            ax.add_patch(Circle((x, y), 0.17, fc="white", ec=INK, lw=1.2, zorder=3))
            ax.plot([x - 0.12, x + 0.12], [y - 0.12, y + 0.12], color=INK, lw=1.2, zorder=4)
            ax.plot([x - 0.12, x + 0.12], [y + 0.12, y - 0.12], color=INK, lw=1.2, zorder=4)
        elif t in ("decision", "merge"):
            ax.add_patch(Polygon([(x, y - DS), (x + DS * 1.25, y), (x, y + DS), (x - DS * 1.25, y)], closed=True, fc=FILL, ec=INK, lw=1.1, zorder=3))
            if lab:
                ax.text(x + n.get("lx", 0.55), y + n.get("ly", -0.42), lab, fontsize=FS - 0.4, style="italic", color="#3a4458",
                        ha=n.get("lha", "left"), va="center", zorder=4)
        elif t in ("fork", "join"):
            ax.add_patch(Rectangle((x - hw, y - BARH / 2), 2 * hw, BARH, fc=INK, ec=INK, zorder=3))
        elif t == "action":
            ax.add_patch(FancyBboxPatch((x - hw, y - hh), 2 * hw, 2 * hh, boxstyle="round,pad=0,rounding_size=0.2", fc=FILL, ec=INK, lw=1.1, zorder=3))
            ax.text(x, y, "\n".join(textwrap.wrap(lab, n.get("wrap", 24))), fontsize=FS, ha="center", va="center", color=INK, zorder=4)
        elif t in ("object", "datastore"):
            ax.add_patch(Rectangle((x - hw, y - hh), 2 * hw, 2 * hh, fc="#fbfcff", ec=INK, lw=1.1, zorder=3))
            txt = "\n".join(textwrap.wrap(lab, n.get("wrap", 24)))
            if t == "datastore":
                txt = "«datastore»\n" + txt
            ax.text(x, y, txt, fontsize=FS - 0.2, ha="center", va="center", color=INK, zorder=4)
        elif t == "accept":  # accept event action (concave pentagon)
            ax.add_patch(Polygon([(x - hw, y - hh), (x + hw, y - hh), (x + hw, y + hh), (x - hw, y + hh), (x - hw + 0.25, y)], closed=True, fc=FILL, ec=INK, lw=1.1, zorder=3))
            ax.text(x + 0.08, y, "\n".join(textwrap.wrap(lab, n.get("wrap", 22))), fontsize=FS, ha="center", va="center", color=INK, zorder=4)
    fig.savefig(out, dpi=220, facecolor="white")
    plt.close(fig)
