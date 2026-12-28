# מרנדר את ציורי הליצ׳י של האפליקציה בבלנדר.
# pip install bpy scipy && python lychee.py out.png 900 40 pair|whole|half|icon
import bpy, sys, math, numpy as np
from mathutils import Vector, Matrix
from scipy.spatial import cKDTree
KIND=sys.argv[4] if len(sys.argv)>4 else 'pair'
out=sys.argv[1]; size=int(sys.argv[2]) if len(sys.argv)>2 else 500; spp=int(sys.argv[3]) if len(sys.argv)>3 else 48
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
def lin(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    return tuple([x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c]+[1])
def mat(name,col,rough=.4,sss=0,coat=0,rad=(1,.4,.3),attr=None,scale=.12):
    m=bpy.data.materials.new(name);m.use_nodes=True;nt=m.node_tree;b=nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=lin(col);b.inputs['Roughness'].default_value=rough
    b.inputs['Subsurface Weight'].default_value=sss;b.inputs['Subsurface Radius'].default_value=rad;b.inputs['Subsurface Scale'].default_value=scale
    b.inputs['Coat Weight'].default_value=coat;b.inputs['Coat Roughness'].default_value=.12
    if attr:
        a=nt.nodes.new('ShaderNodeAttribute');a.attribute_name='h';r=nt.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].color=lin(attr[0]);r.color_ramp.elements[1].color=lin(attr[1])
        nt.links.new(a.outputs['Fac'],r.inputs[0]);nt.links.new(r.outputs[0],b.inputs['Base Color'])
    return m
SHELL=mat('shell','#ff4d86',.42,.25,.25,attr=('#b8003f','#ff3f7d'))
INNER=mat('inner','#ffd9e3',.5,.2)
FLESH=mat('flesh','#f6e6e6',.16,.85,.6,(1,.75,.7),scale=.25)
LEAF=mat('leaf','#04a398',.32,.1,.35,(.2,.8,.7))
STEM=mat('stem','#f0a21c',.55)
def obj(name,v,fa,m,attr=None,smooth=True):
    me=bpy.data.meshes.new(name);me.from_pydata(v.tolist(),[],fa);me.update()
    o=bpy.data.objects.new(name,me);sc.collection.objects.link(o);me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth',[True]*len(me.polygons))
    if attr is not None: a=me.attributes.new('h','FLOAT','POINT');a.data.foreach_set('value',attr.astype('f'))
    return o
def sphere(nu=720,nv=360):
    u=np.linspace(0,2*np.pi,nu,endpoint=False);w=np.linspace(0,np.pi,nv)
    U,W=np.meshgrid(u,w);v=np.stack([np.sin(W)*np.cos(U),np.sin(W)*np.sin(U),np.cos(W)],-1).reshape(-1,3)
    f=[(j*nu+i,(j+1)*nu+i,(j+1)*nu+(i+1)%nu,j*nu+(i+1)%nu) for j in range(nv-1) for i in range(nu)]
    return v,f
D,F=sphere()
def body(d):   # כתפיים רחבות, תחתית צרה, שקע בעוקץ
    z=d[:,2];r=1+.05*z-.16*np.exp(-((1-z)/.05))
    p=d*r[:,None];p[:,2]*=1.05;return p
def bumps(d,n=230,seed=1,amp=.075):
    rng=np.random.default_rng(seed);i=np.arange(n)+.5;ph=np.arccos(1-2*i/n);th=np.pi*(1+5**.5)*i
    c=np.stack([np.sin(ph)*np.cos(th),np.sin(ph)*np.sin(th),np.cos(ph)],-1)+rng.normal(0,.018,(n,3));c/=np.linalg.norm(c,axis=1)[:,None]
    dist,_=cKDTree(c).query(d,k=2);edge=np.clip((dist[:,1]-dist[:,0])/.13,0,1)
    h=(1-(1-edge)**2.2)*.62+.38*np.clip(1-dist[:,0]/.12,0,1)**1.3
    return h,amp*h
def place(o,R,loc,s=1): o.matrix_world=Matrix.Translation(loc)@R.to_4x4()@Matrix.Scale(s,4)
eul=lambda x,y,z:(Matrix.Rotation(math.radians(z),3,'Z')@Matrix.Rotation(math.radians(y),3,'Y')@Matrix.Rotation(math.radians(x),3,'X'))
# הפרי השלם
if KIND!='half':
    h,a=bumps(D);p=body(D)*(1+a)[:,None]
    place(obj('whole',p,F,SHELL,h),eul(12,16,20),(.78,.75,.34),.98)
# פרי חצי קלוף: ספל של קליפה ומתוכו הציפה הלבנה
if KIND in('pair','half'):
    loc=(-.62,-.62,-.22);R=eul(24,-16,0);an=np.arctan2(D[:,1],D[:,0])
    cut=.02+.10*np.sin(3*an+.6)+.055*np.sin(7*an)+.03*np.sin(13*an+2)
    h,a=bumps(D,seed=5);p=body(D)*(1+a)[:,None];keep=p[:,2]<cut
    place(obj('cup',p,[q for q in F if keep[list(q)].all()],SHELL,h),R,loc)
    # הדופן הפנימית, עם שפה שנפתחת מעט החוצה
    q=body(D)*.985;keep2=q[:,2]<cut-.004
    place(obj('inner',q,[x for x in F if keep2[list(x)].all()],INNER),R,loc)
    dent=1-.035*np.exp(-((np.sin(an*.5+.55))/.10)**2)*np.clip(1-np.abs(D[:,2]-.35)/.8,0,1)
    place(obj('flesh',body(D)*(.945*dent)[:,None],F,FLESH),R,loc)
# עלים
def leaf(L,Wd,bend,curl,R,loc):
    n,m=90,40;V=[];
    for i in range(n+1):
        t=i/n;w=Wd*(math.sin(math.pi*t**.8)**.85)*(1-.25*t) if 0<t<1 else 0
        for j in range(m+1):
            s=2*j/m-1;x=t*L;yy=s*w
            z=bend*math.sin(t*math.pi*.9)-curl*t*t+.16*w*abs(s)**1.4+.045*math.exp(-(s/.07)**2)*-(1-t)+.012*math.cos(abs(s)*w*0+ (t*26-abs(s)*5))*min(1,abs(s)*4)*(1-abs(s))
            V.append((x,yy,z))
    f=[(i*(m+1)+j,(i+1)*(m+1)+j,(i+1)*(m+1)+j+1,i*(m+1)+j+1) for i in range(n) for j in range(m)]
    o=obj('leaf',np.array(V),f,LEAF);sm=o.modifiers.new('s','SOLIDIFY');sm.thickness=.03;place(o,R,loc);return o
top=Vector((.98,.62,1.34))
if KIND!='half': leaf(1.25 if KIND=='icon' else 1.75,.46 if KIND=='icon' else .50,.22,.35,eul(38,-24,-14),top+Vector((.0,-.02,.10)))
if KIND!='half': leaf(1.05 if KIND=='icon' else 1.35,.40,.18,.25,eul(-30,-28,196),top+Vector((-.02,0,.16)))
def tube(pts,r):
    c=bpy.data.curves.new('c','CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=6;c.use_fill_caps=True
    sp=c.splines.new('BEZIER');sp.bezier_points.add(len(pts)-1)
    for b,x in zip(sp.bezier_points,pts): b.co=x;b.handle_left_type=b.handle_right_type='AUTO'
    o=bpy.data.objects.new('stem',c);sc.collection.objects.link(o);c.materials.append(STEM)
if KIND!='half': tube([(.90,.70,1.10),top,(.98,.62,1.60),(.80,.60,2.0)],.06)
# אור ומצלמה
def area(loc,e,sz,col=(1,1,1)):
    l=bpy.data.lights.new('a','AREA');l.energy=e;l.size=sz;l.color=col;o=bpy.data.objects.new('a',l);o.location=loc;sc.collection.objects.link(o)
    o.rotation_euler=(Vector((0,0,.2))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
area((-4,-5,6),430,3.2);area((5,-4,1.5),170,4,(1,.93,.95));area((2,5,5),420,3);area((-5,-1,-2),70,4,(1,.85,.9))
w=bpy.data.worlds.new('w');sc.world=w;w.use_nodes=True;w.node_tree.nodes['Background'].inputs[0].default_value=(1,.95,.97,1);w.node_tree.nodes['Background'].inputs[1].default_value=.55
cam=bpy.data.cameras.new('c');cam.type='PERSP';cam.lens=85;co=bpy.data.objects.new('c',cam);sc.collection.objects.link(co);T={'pair':(.17,0,.42),'whole':(.85,.7,.72),'icon':(.84,.7,.66),'half':(-.62,-.6,-.15)}[KIND];cam.lens={'pair':85,'whole':100,'icon':118,'half':135}[KIND];co.location=(T[0],-11.5,T[2]+1.8);sc.camera=co
co.rotation_euler=(Vector(T)-co.location).to_track_quat('-Z','Y').to_euler()
r=sc.render;r.engine='CYCLES';sc.cycles.device='CPU';sc.cycles.samples=spp;sc.cycles.use_denoising=True
r.resolution_x=r.resolution_y=size;r.film_transparent=True;sc.view_settings.view_transform='Standard';r.image_settings.color_mode='RGBA';r.filepath=out
bpy.ops.render.render(write_still=True)
