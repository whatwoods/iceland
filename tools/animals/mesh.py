"""在米制的骨骼绑定姿势下雕刻，导出 Three.js 实例批次直接读取的顶点。"""
import struct
import numpy as np
from scipy.interpolate import PchipInterpolator
from skimage.measure import marching_cubes
from fast_simplification import simplify

TAU = np.pi*2


def unit(vector):
    return vector/np.maximum(1e-10, np.linalg.norm(vector, axis=-1, keepdims=True))


def smooth(a, b, v):
    t = np.clip((v-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def profile(stations, axis):
    p = np.array(stations)
    return PchipInterpolator(p[:, 0], p[:, 1:])(np.clip(axis, p[0, 0], p[-1, 0]))


class Clay:
    """可变截面的体块。软并集同时混合部位权重，简化后再采样。"""
    def __init__(self, low, high, step):
        self.step = step
        self.low = np.array(low)
        self.axes = [np.arange(a, b, step, dtype='f') for a, b in zip(low, high)]
        self.field = np.full(tuple(map(len, self.axes)), 5., dtype='f')
        self.parts = np.zeros(self.field.shape, dtype='f')

    def loft(self, stations, vertical=False, x=0, join=.06, part=0):
        # 每段按轴位置、左右半宽、下沿/后沿、上沿/前沿定义。
        s = np.array(stations)
        w = s[:, 1].max()
        low = [x-w, s[:, 2].min(), s[0, 0]]
        high = [x+w, s[:, 3].max(), s[-1, 0]]
        if vertical:
            low[1:] = low[1:][::-1]
            high[1:] = high[1:][::-1]
        region = tuple(slice(*np.searchsorted(ax, (lo-join, hi+join))) for ax, lo, hi in zip(self.axes, low, high))
        X, Y, Z = np.ix_(*(a[r] for a, r in zip(self.axes, region)))
        q, t = (Y, Z) if vertical else (Z, Y)
        width, start, end = np.moveaxis(profile(s, q).astype('f'), -1, 0)
        r = (end-start)*.5
        d = (np.hypot((X-x)/width, (t-(end+start)*.5)/r)-1)*np.minimum(width, r)
        d = np.maximum(d, np.maximum(s[0, 0]-q, q-s[-1, 0]))
        f, label = self.field[region], self.parts[region]
        blend = np.clip(.5+(f-d)*(.5/join), 0, 1)
        f[:] = f+(d-f)*blend-join*blend*(1-blend)
        label[:] = label+(part-label)*blend

    def surface(self, fleece):
        p, faces, _, _ = marching_cubes(self.field, 0, allow_degenerate=False)
        p = p*self.step+self.low
        # 使正面朝外。等值面简化之后重算顶点法线。
        if (p[faces[:, 0]]*np.cross(p[faces[:, 1]], p[faces[:, 2]])).sum() < 0:
            faces = faces[:, ::-1]
        if fleece:
            x, y, z = p.T
            wool = (1-smooth(.385, .51, z))*smooth(.29, .42, y)
            waves = np.sin(x*104+np.sin(y*37))*np.sin(z*79+y*19)*np.cos(y*105-z*27)
            clumps = np.sin(x*50+z*32)*np.cos(z*40-y*12)*np.cos(y*53+x*17)
            p += normals(p, faces)*((waves*.004+clumps*.009)*wool)[:, None]
        self.points, self.faces = p, faces.copy()

    def reduce(self, triangles):
        from scipy.ndimage import map_coordinates
        p, faces = simplify(self.points, self.faces, target_count=triangles, agg=5)
        parts = map_coordinates(self.parts, ((p-self.low)/self.step).T, order=1, mode='nearest')
        return p, faces, parts


def normals(p, f):
    n = np.zeros_like(p, dtype=float)
    v = np.cross(p[f[:, 1]]-p[f[:, 0]], p[f[:, 2]]-p[f[:, 0]])
    # 顶点按面角分摊法线，避免长条三角形在眼眶、口鼻和绒毛尖端形成黑斑。
    v = unit(v)
    for i in range(3):
        a = unit(p[f[:, (i+1) % 3]]-p[f[:, i]])
        b = unit(p[f[:, (i+2) % 3]]-p[f[:, i]])
        np.add.at(n, f[:, i], v*np.arccos(np.clip((a*b).sum(axis=1, keepdims=True), -1, 1)))
    return unit(n)


class Mesh:
    def __init__(self, lod):
        self.lod = lod
        self.chunks, self.faces = [], []
        self.count = 0

    def add(self, p, faces, color, bone, mask=0, n=None):
        p = np.asarray(p)
        faces = np.asarray(faces)
        n = normals(p, faces) if n is None else n
        if isinstance(color, int):
            color = [color >> 16, color >> 8 & 255, color & 255]
        if isinstance(bone, int):
            bone = [bone, bone, 0]
        self.chunks.append(np.concatenate([p, n, np.broadcast_to(color, p.shape),
                                          np.broadcast_to(bone, p.shape), np.broadcast_to(mask, len(p))[:, None]], axis=1))
        self.faces.append(faces+self.count)
        self.count += len(p)

    def tube(self, path, radii, color, bone, mask=0, sides=6, cross=(1, 0, 0), rib=0., horizontal=False):
        # 无缝截面，起止端收尖。毛束、蹄、羊角和飞羽沿三维曲线扫掠。
        path = np.array(path, dtype=float)
        t = unit(np.gradient(path, axis=0))
        if horizontal:
            t[:] = [0, 1, 0]
        a = unit(cross-(cross*t).sum(axis=1, keepdims=True)*t)
        b = np.cross(t, a)
        theta = np.arange(sides)*TAU/sides
        r = np.array(radii)
        if r.ndim == 1:
            r = np.column_stack((r, r))
        xyz = path[:, None, :] + (r[:, 0:1]*np.cos(theta))[..., None]*a[:, None, :] + (r[:, 1:2]*np.sin(theta))[..., None]*b[:, None, :]
        i = np.arange(len(path)*sides-sides)
        j = i+1-(i % sides == sides-1)*sides
        f = np.r_[np.c_[i, j, i+sides], np.c_[i+sides, j, j+sides]]
        if rib:
            shade = 1 + rib*np.cos(theta*3+np.arange(len(path))[:, None]*.54)
            color = shade.reshape(-1, 1)*np.asarray(color)
        self.add(xyz.reshape(-1, 3), f, color, bone, mask)

    def oval(self, center, size, color, bone, mask=0, sides=8, angle=0., yaw=0.):
        u = np.linspace(-np.pi/2+.025, np.pi/2-.025, max(4, sides//2+1))
        a, b = np.cos(angle), np.sin(angle)
        c, d = np.cos(yaw), np.sin(yaw)
        t = np.array([d*a, -b, c*a])
        self.tube(center+(np.sin(u)*size[2])[:, None]*t, np.cos(u)[:, None]*np.array(size[:2]),
                  color, bone, mask, sides, np.array([c, 0, -d]))

    def binary(self):
        v, f = np.concatenate(self.chunks), np.concatenate(self.faces)
        assert np.isfinite(v).all() and self.count < 65535 and abs(v[:, :3]).max() < 3
        p = np.round(v[:, :3]*10000).astype('<i2')
        n = np.round(v[:, 3:6]*127).astype('i1')
        attr = np.rint(np.clip(v[:, 6:], 0, 255)).astype('u1')
        # 交错之前按语义排列，连续的关节、毛色掩码也易于压缩。
        return b''.join([struct.pack('<HH', len(v), len(f)), p.tobytes(), f.astype('<u2').tobytes(),
                         n.tobytes(), attr[:, :3].tobytes(), attr[:, 3:].tobytes()])
