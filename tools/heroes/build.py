"""在 Blender 5 中生成地标原雕、减面网格及 GT meshcodec 记录。"""

import sys, json, math, random
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
from math import sin, cos, pi, exp, sqrt

ROOT = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT.parent.parent / "半岛环线/car"))
from meshcodec import encode

sites = json.loads((ROOT / "docs/data/landmarks.json").read_text())
assets = ROOT / "public/hero"
counts = {}
parts = []
bake_rect = None
bake_next = None
rng = random.Random(89)
TAU = 2 * pi
# 编号在运行时选择照片材质，模型中保留独立的窗框、门板和截面。
(
    ROCK,
    COLUMN,
    CONCRETE,
    ICE,
    ALUMINUM,
    ASH,
    MOSS,
    RED,
    WHITE,
    GLASS,
    DARK,
    BLUE,
    TIMBER,
    BRONZE,
    GRAVEL,
    IRON,
    JEWEL,
) = range(20, 37)


front_points = []
front_faces = []


def collect_original(ob):
    start = len(front_points)
    source = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = source.to_mesh()
    front_points.extend(v.co.copy() for v in m.vertices)
    front_faces.extend([start + i for i in p.vertices] for p in m.polygons)
    source.to_mesh_clear()


def bake_front(key):
    points = front_points
    tree = BVHTree.FromPolygons(points, front_faces)
    x, y = min(p.x for p in points) - 0.1, min(p.z for p in points) - 0.1
    w, h = max(p.x for p in points) - x + 0.1, max(p.z for p in points) - y + 0.1
    depth = np.zeros((256, 256))
    rgb = np.full((256, 256, 3), 128, dtype=np.uint8)
    front = min(p.y for p in points) - 1
    for j in range(256):
        for i in range(256):
            q, n, _, _ = tree.ray_cast(
                (x + (i + 0.5) * w / 256, front, y + (255.5 - j) * h / 256), (0, 1, 0)
            )
            if q is not None:
                depth[j, i] = -q.y
                if n.y > 0:
                    n = -n
                rgb[j, i, :2] = [round(127.5 + 126 * n.x), round(127.5 + 126 * n.z)]
    # 八个方向取邻近岩檐的最大遮挡角；正射烘焙保存原雕法线和崖面阴影。
    blocked = np.zeros(depth.shape)
    for ax, ay in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)]:
        slope = np.zeros(depth.shape)
        for k in (1, 3, 7, 15):
            ii = np.clip(np.arange(256) + k * ax, 0, 255)
            jj = np.clip(np.arange(256) + k * ay, 0, 255)
            slope = np.maximum(
                slope, (depth[np.ix_(jj, ii)] - depth) / (k * math.hypot(ax * w, ay * h) / 256)
            )
        blocked += slope / np.sqrt(1 + slope * slope)
    rgb[:, :, 2] = np.clip(255 * (1 - blocked / 8), 0, 255)
    np.savez(root_raw / ("m2b2-bake-" + key + ".npz"), rgb=rgb)
    front_points.clear()
    front_faces.clear()
    return [x, y, w, h]


root_raw = ROOT / "data-raw"


def sculpt_rock(ob, scale):
    # 在原网格形态键上沿法线落笔，窄笔触刻节理，横笔触挑出岩檐。
    verts = ob.data.vertices
    xyz = np.array([v.co[:] for v in verts])
    normals = np.array([v.normal[:] for v in verts])
    rng = np.random.default_rng(len(verts))
    shift = np.zeros(len(verts))
    for j in range(25):
        center = xyz[rng.integers(len(verts))]
        delta = xyz - center
        slit = j % 3 != 0
        width = scale * (1.1 if slit else 5.8)
        height = scale * (7.6 if slit else 1.25)
        distance = (
            ((delta[:, 0] + delta[:, 2] * 0.19) / width) ** 2
            + (delta[:, 2] / height) ** 2
            + (delta[:, 1] / (scale * 5.2)) ** 2
        )
        shift += scale * (-1.32 if slit else 1.0) * np.exp(-distance)
    ob.shape_key_add(name="基形")
    strokes = ob.shape_key_add(name="节理与岩檐雕刻")
    strokes.data.foreach_set("co", (xyz + normals * shift[:, None]).astype(np.float32).ravel())
    strokes.value = 1.0
    ob.data.update()


def mesh(points, faces, mat, displacement=0, ratio=1, smooth=False):
    m = bpy.data.meshes.new("雕刻")
    m.from_pydata([(x, -z, y) for x, y, z in points], [], faces)
    m.update()
    ob = bpy.data.objects.new("地标", m)
    bpy.context.collection.objects.link(ob)
    if displacement and len(points) > 2000 and mat in (ROCK, COLUMN, 40):
        sculpt_rock(ob, displacement)
    if displacement:
        tex = bpy.data.textures.new("岩面破碎", "CLOUDS")
        tex.noise_scale = max(0.08, displacement * 2.6)
        tex.noise_depth = 2
        mod = ob.modifiers.new("节理置换", "DISPLACE")
        mod.texture = tex
        mod.strength = displacement
    global bake_next, bake_rect
    if bake_next:
        collect_original(ob)
        bake_rect = bake_front(bake_next)
        bake_next = None
    elif bake_rect is None:
        collect_original(ob)
    if ratio < 1:
        mod = ob.modifiers.new("保留轮廓减面", "DECIMATE")
        mod.ratio = ratio
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    result = ev.to_mesh()
    result.calc_loop_triangles()
    pos = []
    normals = []
    indices = []
    lookup = {}
    for tri in result.loop_triangles:
        face = []
        for idx in tri.vertices:
            v = result.vertices[idx]
            n = v.normal if smooth else tri.normal
            key = (idx, tuple(round(t, 3) for t in n))
            k = lookup.get(key)
            if k is None:
                k = lookup[key] = len(pos)
                pos.append((v.co.x, v.co.z, -v.co.y))
                normals.append((n.x, n.z, -n.y))
            face.append(k)
        indices.append(face)
    parts.append((pos, normals, indices, mat))
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(m)
    if displacement:
        bpy.data.textures.remove(tex)


def grid(nx, ny, fn, mat, disp=0, ratio=1, smooth=True, omit=None):
    pts = [fn(i / nx, j / ny) for j in range(ny + 1) for i in range(nx + 1)]
    faces = []
    for j in range(ny):
        for i in range(nx):
            if omit and omit(i, j):
                continue
            k = j * (nx + 1) + i
            faces.append((k, k + 1, k + nx + 2, k + nx + 1))
    mesh(pts, faces, mat, disp, ratio, smooth)


def rings(x, z, levels, n, mat, phase=0, smooth=False):
    pts = []
    for h, rx, rz, dx, dz in levels:
        pts.extend(
            (x + dx + rx * cos(TAU * i / n + phase), h, z + dz + rz * sin(TAU * i / n + phase))
            for i in range(n)
        )
    faces = [
        (j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n)
        for j in range(len(levels) - 1)
        for i in range(n)
    ]
    faces.extend([tuple(range(n)), tuple(reversed(range(len(pts) - n, len(pts))))])
    mesh(pts, faces, mat, smooth=smooth)


def box(x, y, z, w, h, d, mat):
    a, b = w / 2, d / 2
    pts = [
        (x + i * a, y + j * h, z + k * b)
        for j in [0, 1]
        for i, k in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ]
    mesh(
        pts,
        [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)],
        mat,
    )


def gable(x, y, z, w, h, d, mat):
    pts = [
        (x + a, y + b, z + c) for c in [-d / 2, d / 2] for a, b in [(-w / 2, 0), (w / 2, 0), (0, h)]
    ]
    mesh(pts, [(0, 2, 1), (3, 4, 5), (0, 3, 5, 2), (2, 5, 4, 1), (1, 4, 3, 0)], mat)


def fb(x, y, z=0):
    return noise.fractal(Vector((x, y, z)), 1.1, 2.1, 3)


def falls(s):
    h = s["size"]["height_m"]
    w = s["size"]["width_m"]
    key = s["id"]
    tier = key == "gullfoss"
    cave = key == "seljalandsfoss"
    hexes = key == "svartifoss"
    span = max(72, w * 2.8, h * 3.7)

    def surface(u, v):
        x = (u - 0.5) * span
        side = min(1, abs(x) / (w * 0.55))
        relief = fb(x * 0.049, v * 2.7, 2)
        lip = h * (0.61 if tier else 1)
        top = lip + side * (h * (0.13 + 0.12 * sin(x * 0.064)) + h * 0.07 * fb(x * 0.04, 2))
        y = -h * 0.19 + v * (top + h * 0.19)
        fold = sin(x * 0.041) * 0.63 + fb(x * 0.028, 0) * 0.82
        band = v * (7.7 if h > 25 else 4.5) + fold * 0.43 + 0.17 * fb(x * 0.057, v * 3.3)
        ledge = (0.5 + 0.5 * cos(TAU * (band % 1) ** 0.48)) ** 2
        z = -3 + side * (h * (0.13 + 0.075 * sin(x * 0.067)) + relief * h * 0.11)
        z += side * (
            ledge * h * 0.043 * (0.58 + 0.62 * fb(x * 0.031, v * 2, 3))
            + fb(x * 0.13, y * 0.19) * h * 0.047
        )
        z += side * h * (0.041 * abs(sin(x * 0.197 + v)) + 0.086 * fb(x * 0.059, v * 1.3, 4))
        edge = max(0, (abs(u - 0.5) - 0.33) / 0.17)
        top_weight = edge * edge * (3 - 2 * edge)
        y = y * (1 - top_weight * 0.71) - top_weight * h * 0.07
        z -= exp(-((x / (w * 0.86)) ** 2)) * (sin(pi * v) ** 1.3) * h * (0.45 if cave else 0.11)
        if tier:
            z -= 26
        return x, y, z

    global bake_next
    bake_next = key
    grid(134, 79, surface, COLUMN if hexes else ROCK, h * 0.018, 0.23)

    def cap(u, v):
        x, y, z = surface(u, 1)
        return x, y + v * h * (0.12 + 0.08 * fb(x * 0.025, v)), z - v * h * 0.88

    grid(93, 12, cap, MOSS, h * 0.013, 0.38)
    if cave:
        reach = 146

        def bank(u, v):
            x = (u - 0.5) * max(62, span * 0.9)
            return x, 0.09 + 0.11 * fb(x * 0.077, v * 18), v * reach - 4

        grid(42, 51, bank, 37, 0, 0.48)
    if hexes:
        for i in range(66):
            x = (i - 32.5) * 0.66
            low = h * (0.31 + 0.26 * rng.random()) + abs(x) * 0.09
            rings(
                x,
                -1.7 - 1.8 * cos(x * 0.13),
                [(low, 0.43, 0.53, 0, 0), (h + 0.5 + abs(x) * 0.09, 0.48, 0.54, 0.27, 0)],
                6,
                COLUMN if i % 5 else ROCK,
            )
    if tier:
        for sign in [-1, 1]:

            def bank(u, v):
                z = 8 + u * 170
                x = sign * (w * 0.32 - u * 26 + 7 * sin(u * 7) + v * 4)
                height = h * (1.16 if sign > 0 else 0.16 + 0.41 * u)
                top = height + 4 * sin(u * 7) + 3 * fb(u * 11, v * 0.35)
                return x, v * top - 3, z + fb(u * 5, v) * 3

            grid(68, 24, bank, ROCK, 1.2, 0.48)

            def shoulder(u, v):
                x, y, z = bank(u, 1)
                return x + v * sign * 18, y + v * (2.5 + 3 * fb(u * 6, v)), z

            grid(49, 8, shoulder, MOSS, 0.56, 0.60)
        # 观景岸的石块、草丛和花冠以同一份近景高程落地。
        cover = random.Random(64032)
        for i in range(64):
            x = -90 + cover.uniform(-9, 17)
            z = 60 + cover.uniform(-8, 15)
            r = cover.uniform(0.12, 0.61)
            rings(
                x,
                z,
                [
                    (-0.12, r, r * 0.71, 0, 0),
                    (r * 0.38, r * 0.87, r * 0.63, 0.03, 0),
                    (r * 0.62, r * 0.44, r * 0.32, 0.08, 0),
                ],
                6,
                34 if i % 3 == 0 else 41,
            )
            if i % 3:
                for j in range(3):
                    dx = x + cover.uniform(-r * 0.4, r * 0.4)
                    rings(
                        dx,
                        z,
                        [(r * 0.51, 0.012, 0.012, 0, 0), (r * 0.66, 0.068, 0.051, 0.011, 0.013)],
                        5,
                        42,
                    )
    if key == "hengifoss":
        for j in range(4):

            def strata(u, v):
                x, y, z = surface(u, 0.26 + j * 0.15 + v * 0.014)
                return x, y, z + 0.7

            grid(52, 2, strata, ASH)
    if key in ["skogafoss", "kirkjufellsfoss"]:
        return
    for i in range(90 if not tier else 42):
        x = (rng.random() - 0.5) * max(w * 3, 45)
        z = h * 0.19 + rng.random() * max(h * 0.9, 17)
        r = 0.12 + rng.random() ** 3 * min(2, h * 0.055)
        rings(
            x,
            z,
            [
                (-0.24, r * 0.88, r, 0, 0),
                (r * 0.26, r * 1.25, r, 0.03, 0),
                (r * 0.62, r * 0.55, r * 0.48, r * 0.23, 0),
            ],
            7,
            GRAVEL,
            phase=rng.random(),
            smooth=True,
        )


def stacks():
    for x, z, h, w, bend, bulk in [
        (-64, 1, 65, 16, 1, 0.42),
        (-80, 4, 43, 8, -5, 0.31),
        (-49, 1, 42, 7, 1, 0.46),
        (9, 9, 29, 5, -4, 0.24),
        (64, -3, 47, 11, -6, 0.51),
        (76, -2, 24, 6, 1, 0.4),
    ]:
        shape = [1.12, 0.88, 0.62, bulk, bulk * 0.91, 0.15]

        def face(u, v):
            a = TAU * u
            t = v * (len(shape) - 1)
            k = min(len(shape) - 2, int(t))
            r = w * (shape[k] + (shape[k + 1] - shape[k]) * (t - k))
            ribs = (
                1
                + 0.085 * cos(a * 13)
                + 0.12 * sin(a * 3 + v * 2)
                + 0.065 * fb(u * 12, v * 7)
                + 0.05 * cos(v * 57)
            )
            return (
                x + r * ribs * cos(a) + bend * v**1.6,
                h * v - 2,
                z + r * ribs * 0.75 * sin(a) + 2 * sin(v * 3),
            )

        grid(35, 35, face, COLUMN, 0.56, 0.38)


def arch():
    def wall(u, v, side):
        x = (u - 0.5) * 126
        opening = max(0, 1 - abs((x + 2) / 32) ** 3) ** 0.65 * 29
        top = 42 + 3 * cos(x * 0.047) + fb(x * 0.064, 1) * 2.6 - 5 * (abs(x) / 63) ** 4
        return (
            x,
            opening - 3 + (top - opening + 3) * v,
            side * (13 + 2 * sin(x * 0.08) + 1.8 * fb(x * 0.06, v * 7) + 1.1 * cos(v * 43)),
        )

    for s in [-1, 1]:
        grid(105, 28, lambda u, v: wall(u, v, s), 40, 1.05, 0.32)
    for top in [0, 1]:

        def cross(u, v):
            x, y, z = wall(u, top, -1)
            _, _, end = wall(u, top, 1)
            return x, y + fb(u * 8, v) * 1.7, z + (end - z) * v

        grid(85, 16, cross, MOSS if top else 40, 0.73, 0.44)

    # 海岬在陆侧连续抬高，接入已有 DEM 的主崖，而非孤立石门。
    def mainland(u, v):
        x = -53 - 190 * u
        z = 15 + 156 * u + 23 * sin(4 * u) + 9 * fb(u * 5, v * 0.42)
        crest = 39 + 59 * u + 11 * sin(5.3 * u) + 6 * fb(u * 8, 0.5)
        return (
            x + 5 * fb(u * 8, v * 2),
            -3 + v * crest,
            z + 6 * fb(u * 8, v * 4) + 2 * cos(v * 33 + u * 6),
        )

    grid(95, 33, mainland, 40, 1.35, 0.42)

    def grass(u, v):
        x, y, z = mainland(u, 1)
        return x + v * 13, y + v * (6 + 7 * sin(u * 6)), z - v * (33 + 42 * u)

    grid(89, 11, grass, MOSS, 1.04, 0.52)


def rim(key):
    if key == "kirkjufell":

        def mountain(u, v):
            a = u * TAU
            t = v
            ledge = max(0, sin(61 * t + 1.5 * cos(a))) ** 4
            r = (
                (1 - t) ** 0.68
                * (1 - 0.15 * sin(t * pi * 1.7))
                * (1 + 0.05 * ledge + 0.048 * fb(u * 7, v * 8))
            )
            return (480 * r * cos(a) + 65 * t, 462 * v - 4, 320 * r * sin(a))

        grid(97, 65, mountain, ROCK, 4, 0.28)
    else:

        def ice(u, v):
            x = (u - 0.5) * 2700
            return (
                x,
                5 + v * (54 + 31 * fb(u * 26, v * 2)) + v**1.7 * 135,
                -1000 - v * 1950 + 75 * sin(u * 12) + 38 * fb(u * 25, v * 9),
            )

        grid(170, 62, ice, ICE, 19, 0.32)
        grid(
            120,
            7,
            lambda u, v: (ice(u, 0)[0], -4 + v * (37 + 15 * fb(u * 31, 0)), ice(u, 0)[2] + 12 * v),
            ICE,
            5,
            0.65,
        )
        for side in [-1, 1]:

            def ridge(u, v):
                x = side * (630 + u * 2600 + v * 700)
                return (
                    x,
                    v * (370 + 165 * sin(u * 8) + 142 * fb(u * 8, 2)),
                    -2500 - u * 700 - v * 1350,
                )

            grid(63, 22, ridge, 39, 11, 0.45)


def wreck():
    def skin(u, v):
        a = v * TAU
        shape = np.interp(
            u, [0, 0.035, 0.10, 0.18, 0.62, 0.87, 1], [0.25, 0.59, 0.84, 1, 1, 0.85, 0.63]
        )
        tear = max(0, (u - 0.78) / 0.22)
        dent = 0.1 * fb(u * 10, cos(a) * 2, sin(a) * 1.8) - 0.21 * exp(
            -(((u - 0.41) / 0.12) ** 2)
        ) * max(0, sin(a - 1.2))
        r = 1.2 * shape + dent
        return (
            9.8 - 19.6 * u + tear * (0.53 * sin(a * 7) + 0.31 * cos(a * 11)),
            1.45 + 0.16 * (1 - u) + r * cos(a) - 0.31 * u,
            r * sin(a) + 0.07 * sin(9 * u),
        )

    def holes(i, j):
        side = min(j, 31 - j)
        return (
            (14 < i < 39 and 6 <= side <= 8 and (i - 16) % 4 < 3)
            or (3 <= i <= 8 and 3 <= side <= 6 and i != 6)
            or (39 <= i <= 43 and 5 <= side <= 14)
            or (i > 44 + int(2.2 * sin(j * 2.7)))
            or (9 < i < 15 and j in [2, 3, 4])
            or ((i - 31) ** 2 + (j - 2) ** 2 < 9)
        )

    grid(48, 32, skin, ALUMINUM, 0, 1, True, holes)
    for u in [0.08, 0.16, 0.28, 0.42, 0.57, 0.73, 0.86, 0.91, 0.95]:

        def rib(a, b):
            x, y, z = skin(u + a * 0.005, b)
            return x, 1.24 + (y - 1.24) * 0.955, z * 0.955

        grid(1, 27, rib, IRON)
    box(-0.5, 0.53, 0, 16, 0.10, 1.85, DARK)
    # 阴影里的后舱隔框和驾驶舱仪表台透过缺口可见。
    for x, r in [(6.3, 0.70), (-6.9, 0.77)]:
        grid(1, 22, lambda u, v: (x, 1.41 + r * u * cos(TAU * v), r * u * sin(TAU * v)), DARK)
    box(7.6, 1.27, 0, 0.86, 0.29, 1.56, DARK)
    for x in [-4.6, -2.9, -1.2, 0.5, 2.2, 3.9]:
        box(x, 0.68, 0, 0.065, 0.83, 1.38, IRON)
    for sign in [-1, 1]:
        for which in [0, 1]:

            def wing(u, v):
                return (
                    3.4 - u * 4.5 - v * 0.67,
                    0.62 + 0.4 * (1 - u * u) * which - 0.085 * v,
                    sign * (0.75 + v * (2 + 0.24 * sin(u * 21))),
                )

            grid(16, 5, wing, ALUMINUM)

        def nacelle(u, v):
            a = TAU * v
            return (1.4 + u * 2.1, 0.77 + 0.58 * cos(a), sign * 2.1 + 0.56 * sin(a))

        grid(6, 22, nacelle, ALUMINUM)
        for j in range(6):
            box(-7.9 - j * 0.14, 0.73 + 0.12 * j, sign * (0.37 + 0.1 * j), 1.4, 0.038, 0.044, IRON)


def opening(x, y, z, w, h, side=False):
    def piece(forward, across, up, width, height, depth, mat):
        if side:
            box(x + forward, y + up, z + across, depth, height, width, mat)
        else:
            box(x + across, y + up, z + forward, width, height, depth, mat)

    piece(0, 0, 0, w + 0.17, h + 0.16, 0.2, WHITE)
    piece(0.105, 0, 0.09, w, h, 0.036, GLASS)
    piece(0.14, 0, 0.09, 0.073, h, 0.05, WHITE)
    piece(0.14, 0, h * 0.66, w, 0.077, 0.07, WHITE)
    piece(0.12, 0, -0.03, w + 0.27, 0.09, 0.34, WHITE)


def tower(x, z, w, h, roof, body):
    box(x, 0, z, w, h * 0.62, w, body)
    for a in [-0.21, 0.21]:
        opening(x + a * w, h * 0.39, z + w * 0.5, w * 0.20, h * 0.15)
    rings(
        x,
        z,
        [
            (h * 0.62, w * 0.78, w * 0.78, 0, 0),
            (h * 0.68, w * 0.67, w * 0.67, 0, 0),
            (h * 0.97, 0.065, 0.065, 0, 0),
        ],
        4,
        roof,
        pi / 4,
    )
    box(x, h * 0.96, z, 0.09, h * 0.04, 0.09, IRON)


def church(key):
    if key == "hallgrimskirkja":
        box(0, -0.4, -16, 18, 20, 53, CONCRETE)
        gable(0, 19.6, -16, 19, 6, 54, DARK)
        for sign in [-1, 1]:
            for i in range(25):
                t = (i + 0.55) / 25
                x = sign * (4.5 + t * 23)
                h = 4.9 + 42 * (1 - t) ** 2.34
                for back in [0, 1]:
                    z = 10 - 8 * t - 2.3 * back
                    rings(
                        x,
                        z,
                        [
                            (-0.6, 0.81, 1.34, 0, 0),
                            (h, 0.81, 1.34, 0, 0),
                            (h + 0.27, 0.69, 1.19, 0, 0),
                        ],
                        6,
                        CONCRETE,
                        pi / 6,
                    )
        box(0, 0, 9, 9.4, 55, 9.2, CONCRETE)
        for sign in [-1, 1]:
            for k in range(4):
                x = sign * (4.32 - k * 0.68)
                rings(
                    x,
                    13.6,
                    [(-0.25, 0.48, 0.83, 0, 0), (55.7 + k * 0.72, 0.48, 0.83, 0, 0)],
                    6,
                    CONCRETE,
                )
        for x in [-1.54, 0, 1.54]:
            box(x, 18.5, 13.72, 0.75, 28.3, 0.12, DARK)
            for k in range(5):
                box(x, 20 + k * 5, 13.84, 0.83, 0.14, 0.19, CONCRETE)
        rings(
            0,
            9,
            [
                (55, 7, 7, 0, 0),
                (61.8, 6.2, 6.1, 0, 0),
                (65, 4.4, 4.4, 0, 0),
                (73.7, 0.36, 0.36, 0, 0),
                (74.5, 0.07, 0.07, 0, 0),
            ],
            4,
            CONCRETE,
            pi / 4,
        )
        for x in [-2, 0, 2]:
            box(x, 56.5, 13.49, 0.77, 3.7, 0.2, DARK)

        def dial(u, v):
            a = u * TAU
            return (1.78 * cos(a) * v, 52.6 + 1.78 * sin(a) * v, 13.81)

        grid(36, 1, dial, WHITE)
        for k in range(12):
            a = k * TAU / 12
            box(sin(a) * 1.43, 52.47 + 1.43 * cos(a), 13.85, 0.13, 0.23, 0.045, IRON)
        box(0, 52.6, 13.9, 0.12, 1.13, 0.08, DARK)
        box(0.38, 52.55, 13.9, 0.82, 0.13, 0.08, DARK)
        for i in range(5):
            box(0, -0.05 + i * 0.16, 17.8 - i * 0.48, 9 - i * 0.27, 0.19, 4.5, CONCRETE)
        box(0, 0.72, 14.07, 4.6, 6.9, 0.75, CONCRETE)
        box(0, 0.76, 14.48, 3.62, 5.78, 0.12, BRONZE)
        for x in [-0.9, 0.9]:
            box(x, 3.5, 14.57, 0.075, 0.62, 0.085, WHITE)
        for i in range(3):
            box(-5, i * 0.32, 42, 5 - i * 0.38, 0.34, 6 - i * 0.43, CONCRETE)
        rings(-5, 42, [(0.94, 2.51, 2.14, 0, 0), (4.4, 1.72, 1.42, 0.34, -0.26)], 5, ROCK)
        rings(
            -4.7,
            42,
            [
                (4.42, 0.68, 0.48, 0, 0),
                (5.7, 0.49, 0.39, 0, 0),
                (6.39, 0.64, 0.42, 0, 0),
                (6.66, 0.27, 0.25, 0, 0),
                (7.1, 0.23, 0.21, 0.03, 0),
            ],
            8,
            BRONZE,
        )
    elif key == "akureyrarkirkja":
        box(0, -0.4, -5, 18, 10.7, 30, CONCRETE)
        gable(0, 10.3, -5, 18.4, 4.5, 30.5, DARK)
        for x in [-7.4, 7.4]:
            box(x, -0.1, 10, 5.6, 17.9, 5.6, CONCRETE)
            gable(x, 17.8, 10, 5.95, 2.2, 6, DARK)
            for dx in [-1, 0, 1]:
                opening(x + dx, 12, 12.84, 0.52, 4.2)
        for j in range(5):
            opening((j - 2) * 1.14, 4, 10.12, 0.81, 7.4)
        box(0, 0.1, 10.3, 3.9, 3.3, 0.24, BRONZE)
        for i in range(14):
            box(0, -i * 0.28, 14 + i, 9, 0.36, 1.2, CONCRETE)
    else:
        black = key == "budakirkja"
        blue = key == "seydisfjardarkirkja"
        w = 5.8 if black else 8.4 if blue else 8.8
        body = DARK if black else BLUE if blue else TIMBER
        roof = DARK if black or blue else RED
        box(0, -0.25, -w * 0.26, w, w * 0.69, w * 2.06, body)
        gable(0, w * 0.44, -w * 0.26, w * 1.02, w * 0.67, w * 2.1, body)
        gable(0, w * 0.66, -w * 0.26, w * 1.10, w * 0.51, w * 2.14, roof)
        tower(0, w * 0.79, w * 0.39, 8 if black else 13 if blue else 18, roof, body)
        box(0, 0, w * 0.99, w * 0.22, w * 0.35, 0.18, WHITE)
        box(0, 0.06, w * 1.005, w * 0.17, w * 0.30, 0.16, BRONZE)
        for sign in [-1, 1]:
            for j in range(4):
                x = sign * w * 0.505
                z = (j * 0.43 - 0.92) * w
                if sign > 0:
                    opening(x, w * 0.21, z, w * 0.13, w * 0.31, True)
                else:
                    box(x, w * 0.21, z, 0.20, w * 0.34, w * 0.16, WHITE)
                    box(x - 0.12, w * 0.23, z, 0.08, w * 0.28, w * 0.117, GLASS)
        if blue:
            for j, mat in enumerate([RED, BRONZE, WHITE, MOSS, BLUE, DARK]):
                box((j - 2.5) * 0.7, 0.04, 23, 0.71, 0.04, 26, mat)


def floe():
    def shell(u, v):
        a = TAU * u
        r = (0.28 + 0.68 * sin(pi * (0.10 + 0.84 * v)) ** 0.58) * (
            1 + 0.16 * cos(3 * a + 1) + 0.11 * cos(5 * a + v * 2)
        )
        return (
            r * cos(a) + 0.28 * v,
            -0.36 + v * 1.46 + 0.14 * sin(3 * a) * v + r * 0.13 * fb(v * 5, u * 12),
            r * 0.82 * sin(a),
        )

    grid(44, 24, shell, JEWEL, 0.12, 0.39)
    grid(
        44,
        7,
        lambda u, v: (shell(u, 1)[0] * v, 1.15 + 0.11 * v * sin(u * TAU * 3), shell(u, 1)[2] * v),
        JEWEL,
        0.04,
        0.60,
    )


def export(name):
    p = []
    n = []
    tri = []
    m = []
    for pts, nor, faces, kind in parts:
        start = len(p)
        tri.extend(tuple(k + start for k in face) for face in faces)
        p.extend(pts)
        n.extend(nor)
        m.extend([kind] * len(pts))
    record, stream, _ = encode(
        p,
        tri,
        n,
        mat=m,
        step=0.018 if name not in ["solheimasandur-dc3", "budakirkja"] else 0.006,
        nor_bits=8,
    )
    global bake_rect
    record["bake"] = bake_rect if bake_rect is not None else bake_front(name)
    bake_rect = None
    record["z"] = stream
    (assets / (name + ".js")).write_text(
        "window.islandHero("
        + json.dumps(name)
        + ","
        + json.dumps(record, separators=(",", ":"))
        + ");\n"
    )
    counts[name] = len(tri)
    parts.clear()
    print(name, len(tri), flush=True)


if __name__ == "__main__":
    assets.mkdir(exist_ok=True)
    root_raw.mkdir(exist_ok=True)
    for s in sites:
        key = s["id"]
        if s["type"] == "waterfall":
            falls(s)
        elif s["type"] == "church":
            church(key)
        elif key == "reynisdrangar":
            stacks()
        elif key == "dyrholaey":
            arch()
        elif key == "solheimasandur-dc3":
            wreck()
        elif key in ["jokulsarlon", "kirkjufell"]:
            rim(key)
        else:
            continue
        export(key)
    floe()
    export("ice-floe")
    church("vikurkirkja")
    export("vikurkirkja")
    (ROOT / "data-raw/m2b2-triangles.json").write_text(json.dumps(counts, indent=2))
