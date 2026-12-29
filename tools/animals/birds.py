"""按物种绘制喙、覆羽、飞羽、尾扇和脚。展开翼展分别为 1.34、0.57、0.72 米。"""
import numpy as np
from mesh import Mesh, Clay, smooth

# 种别、躯干、头部、肩轴、腕轴、翼尖、脚的位置。所有坐标都和姿态使用同一米制。
gull = 'gull'
puffin = 'puffin'
plover = 'plover'
wings = {gull:(.055,.198,.021,.31,.67,.206),puffin:(.052,.159,.025,.133,.285,.115),
         plover:(.041,.139,.017,.177,.36,.113)}
hips = {gull:(.031,.116,-.033),puffin:(.038,.095,-.024),plover:(.017,.095,-.007)}
eyes = {gull:(.052,.269,.213),puffin:(.06,.251,.094),plover:(.037,.181,.098)}


def color(n):
    return np.array([n>>16,n>>8&255,n&255],float)


def form(kind):
    if kind==gull:
        shape = Clay([-.12,.031,-.275],[.12,.361,.274],.004)
        shape.loft([(-.232,.006,.18,.189),(-.178,.038,.137,.196),(-.084,.078,.082,.214),
                    (.016,.092,.07,.229),(.085,.079,.084,.225),(.133,.062,.131,.227),
                    (.177,.041,.169,.213),(.189,.008,.173,.202)])
        shape.loft([(.15,.046,.074,.158),(.19,.064,.069,.187),(.236,.057,.087,.219),
                    (.27,.061,.113,.237),(.309,.037,.141,.225),(.321,.008,.17,.198)],True,join=.027)
        shape.loft([(.14,.024,.245,.303),(.185,.062,.201,.322),(.219,.051,.224,.308),
                    (.241,.029,.23,.292),(.256,.005,.25,.264)],join=.015)
    elif kind==puffin:
        shape = Clay([-.094,.003,-.146],[.094,.333,.16],.0032)
        shape.loft([(-.119,.013,.082,.113),(-.092,.045,.048,.132),(-.056,.07,.028,.17),
                    (.003,.084,.032,.211),(.045,.079,.057,.221),(.081,.062,.091,.225),
                    (.103,.034,.116,.203),(.111,.015,.14,.173)])
        shape.loft([(.143,.049,-.034,.089),(.187,.065,-.029,.109),(.239,.069,-.025,.131),
                    (.269,.061,-.014,.122),(.3,.034,.013,.088),(.308,.005,.04,.067)],True,join=.025)
    else:
        shape = Clay([-.078,.027,-.169],[.078,.229,.15],.0026)
        shape.loft([(-.121,.008,.126,.148),(-.086,.034,.096,.149),(-.032,.055,.07,.157),
                    (.02,.057,.066,.168),(.063,.046,.079,.168),(.085,.036,.098,.151),(.104,.006,.122,.139)])
        shape.loft([(.117,.032,.022,.086),(.152,.038,.022,.106),(.18,.041,.031,.118),
                    (.209,.027,.055,.104),(.218,.006,.066,.089)],True,join=.018)
    shape.surface(False)
    return shape


def plumage(kind, p):
    x,y,z = p.T
    if kind==gull:
        plane = .183+.18*z
        back = (y > plane) & (z < .075) & (y > .142)
        dye = np.where(back[:,None],color(0x98a6b4),color(0xf9f9f6))
        neck = smooth(.095,.173,z)*smooth(.164,.252,y)
    elif kind==puffin:
        face = smooth(1.27,.78,(z-.071)**2/.089**2+(y-.247)**2/.045**2)*smooth(.068,.101,z+y*.36)
        dark = np.maximum(smooth(-.008,.008,y*.93-.111-z),smooth(.177,.194,y))
        dye = color(0x222633)*dark[:,None]+color(0xfff9ec)*(1-dark[:,None])
        dye = dye*(1-face[:,None]) + color(0xf5f0de)*face[:,None]
        neck = smooth(.17,.239,y)
    else:
        black = (z>.058)&(y<.177) | (abs(x)<.031)&(y<.13)
        gold = (y>.13+.41*z)|(y>.19)
        gold &= ~(abs(x)>.016)&(z>.08) | (z<.069) | (y>.198)
        flecks = np.sin(x*514+y*218)*np.sin(z*344+y*157)
        dye = np.where(black[:,None],color(0x292321),color(0xfffaeb))
        gold_coat = np.where((flecks>.07)[:,None],color(0xe9bd67),color(0x796041))
        dye[gold] = gold_coat[gold]
        neck = smooth(.041,.082,z)*smooth(.112,.171,y)
    return dye,np.c_[np.zeros(len(p)),np.full(len(p),2),neck*255]


def bill(m, kind):
    lod = m.lod
    eyesize = .0053 if kind==gull else .0065
    for s in [-1,1]:
        x, y, z = eyes[kind]
        if kind==puffin:
            m.oval([s*x,y-.005,z-.002],[.008,.013,.011],0x343239,2,sides=9,angle=-.38,yaw=-s*.31)
            m.tube([(s*.064,.251,.096),(s*.063,.238,.092),(s*.058,.221,.078)],[.005,.004,.001],0x24242b,2)
        if kind==plover:
            m.oval([s*.031,.194,.089],[.009,.004,.023],0xfffaea,2,sides=7,angle=.12,yaw=-s*.29)
        if lod==2:
            continue
        m.oval([s*(x+.002),y,z],[eyesize*1.18]*3,0xf4a326 if kind!=plover else 0x33291f,13,sides=7)
        m.oval([s*(x+.0036),y,z+.001],[eyesize]*3,0x100f12,13,sides=8)
        if lod==0:
            m.oval([s*(x+.008),y+.002,z+.002],[.0016]*3,0xffffff,13,sides=5)
    n = [10,7,4][lod]
    if kind==puffin:
        path = [(0,.244,.104),(0,.243,.126),(0,.24,.139),(0,.236,.145),
                (0,.232,.154),(0,.23,.157),(0,.22,.175),(0,.207,.191),(0,.202,.194)]
        radii = [(.04,.043),(.036,.046),(.033,.042),(.031,.041),
                 (.027,.037),(.025,.035),(.016,.024),(.006,.008),(.001,.002)]
        bill = [0x40536a,0x415568,0x495c6b,0xffbb28,0xffa923,0xf95c15,0xf44d10,0xed4d18,0xdf4616]
        m.tube(path,radii,np.repeat([color(c) for c in bill],n,axis=0),2,sides=n)
        for s in [-1,1]:
            m.oval([s*.048,.219,.111],[.014,.01,.014],0xffb516,8,sides=n)
        m.tube([(0,.218,.111),(0,.21,.143),(0,.202,.185)],[(.033,.014),(.024,.012),(.003,.003)],
               0xdb491b,8,sides=n)
    else:
        scale, y, z = (.91,.252,.232) if kind==gull else (.345,.177,.11)
        col = 0xeaaa28 if kind==gull else 0x2e2922
        path = np.array([[0,.002,0],[0,.006,.049],[0,.002,.097],[0,-.009,.114]])
        m.tube(np.array([0,y,z])+path*scale, np.array([.017,.011,.012,.001])*scale,col,2,sides=n)
        m.tube(np.array([0,y,z])+(path-[0,.011,0])*scale,np.array([.014,.009,.005,.001])*scale,col,8,sides=n)
        if kind==gull and lod==0:
            m.oval([0,.24,.312],[.011,.007,.011],0xb53726,8)


def feathers(m, kind):
    lod = m.lod
    base, h, z, wrist, span, chord = wings[kind]
    dark = 0x23262e if kind!=plover else 0x464034
    mantle = {gull:0xa6b2c1,puffin:0x272c37,plover:0xa17e4c}[kind]
    n = [11,7,4][lod]
    for i,s in enumerate([-1,1]):
        arm, hand = 3+i, 5+i
        def point(t,u=0,depth=0):
            # 前缘先前掠，初级飞羽逐渐后掠，翼尖比翼根薄。
            w = 1-.14*t-.78*smooth(.56,1.03,t)
            lead = .36+.31*np.sin(t*4.38)-.58*smooth(.73,1.05,t)
            return [s*(base+(span-base)*t),h+chord*(.083*np.sin(t*4.8)-.051*t+depth),z+chord*(lead-u*w)]
        def binding(t):
            return [arm,hand,255*smooth(wrist*.773,wrist*1.23,base+(span-base)*t)]
        # 初级与次级飞羽分两排错落，白腰带和黑翼尖在俯视、仰视都有轮廓。
        for j in range(n):
            t = .016+.93*(j+.5)/n
            tip = min(1.03,t+.052+t*.044)
            path = [point(t-.099,.24),point(t,.573),point((t+tip)*.5,.84),point(tip,1.09-.095*t)]
            w = (span-base)*.88/n
            col = dark if t>.56 or kind!=gull else 0xd3dae0
            sides = [6,4,3][lod]
            bone = np.repeat([binding(u) for u in [t-.099,t,(t+tip)*.5,tip]],sides,axis=0)
            m.tube(path,[(w*.71,.013),(w,.011),(w*.91,.007),(w*.41,.001)],col,bone,sides=sides)
            if t>.73 and kind==gull and lod==0:
                m.oval(point(tip-.018,.854),[.017,.005,.014],0xf6f6f6,hand,sides=6)
        # 弯曲翼面。每个弦截面绕跨度轴一周，法线在前缘连续。
        pts, tint, bones, idx = [],[],[],[]
        steps, rings = [(21,14),(13,8),(7,6)][lod]
        for j in range(steps):
            t = -.041+1.064*j/(steps-1)
            for k in range(rings):
                angle = 2*np.pi*k/rings
                u = .382+.415*np.cos(angle)
                depth = .126*np.sin(angle)*(1-.73*t)+.043*np.sin(3.14*u)
                if j==0 or j==steps-1:
                    depth *= .1
                rgb = mantle if t<.82 else dark
                if depth<0 and kind!=puffin:
                    rgb = 0xece9e1 if t<.75 else 0x646269
                if kind==plover and depth>0 and j%3==0 and k%2:
                    rgb = 0xebbe72
                pts.append(point(t,u,depth))
                bones.append(binding(t))
                tint.append(color(rgb))
                if j<steps-1:
                    a = j*rings+k
                    b = j*rings+(k+1)%rings
                    idx.extend([[a,b,a+rings],[a+rings,b,b+rings]])
        idx = np.array(idx)
        if s<0:
            idx = idx[:,::-1]
        m.add(pts,idx,tint,bones)
    d = {gull:.293,puffin:.161,plover:.157}[kind]
    for t in np.linspace(-1,1,[9,5,3][lod]):
        y0 = h*.869
        m.tube([(0,y0,-d*.23),(t*base*.77,y0,-d*.74),(t*base*1.48,y0+d*.083,-d*(1-.05*abs(t)))],
               [(base*.4,.007),(base*.52,.01),(.003,.001)],0xf5f6fa if kind==gull else dark,7,sides=[6,4,3][lod])


def feet(m,kind):
    x,y,z = hips[kind]
    r = {gull:.006,puffin:.009,plover:.0037}[kind]
    col = {gull:0xf0a53e,puffin:0xf96518,plover:0x352e29}[kind]
    for i,s in enumerate([-1,1]):
        leg, foot = 9+i,11+i
        m.tube([(x*s,y,z),(x*s,.57*y,z-y*.196),(x*s,.009,z+.012)], [r*1.77,r,r*.89],
               col,leg,sides=[7,5,3][m.lod])
        toes = [0] if m.lod==2 else [-1,0,1]
        for j in toes:
            m.tube([(x*s,.009,z+.012),(x*s+j*.13*y,.0065,z+.41*y),(x*s+j*.25*y,.003,z+y*.63)],
                   [r,r*.71,.001],col,foot,sides=4)
        if kind!=plover:
            m.oval([x*s,.005,z+y*.43],[y*.26,.005,y*.335],col,foot,sides=[8,5,4][m.lod])


def bird(kind):
    clay = form(kind)
    for i in range(3):
        m = Mesh(i)
        p,f,_ = clay.reduce([3392,830,212][i])
        dye,bone = plumage(kind,p)
        m.add(p,f,dye,bone)
        bill(m,kind)
        feathers(m,kind)
        feet(m,kind)
        yield m
