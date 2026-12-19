import bpy,math,json,os

from math import sin,cos,pi

bpy.ops.wm.read_factory_settings(use_empty=True)

data={}

def asset(name,n,m,fn,col,off,scale):

 v=[];faces=[];uv=[]

 for j in range(m+1):

  for i in range(n+1):

   a=i*2*pi/n;t=j/m

   x,y,z=fn(a,t);v.append((x,-z,y));uv.append((i/n,t))

   k=len(v)-1

   if j*i:faces.append((k-n-2,k-1,k,k-n-1))

 mesh=bpy.data.meshes.new(name);mesh.from_pydata(v,[],faces);mesh.update()

 ob=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(ob);ob.location=off;ob.scale=(scale,)*3

 mat=bpy.data.materials.new(name);mat.diffuse_color=(*col,1);mesh.materials.append(mat)

 layer=mesh.uv_layers.new()

 for p in mesh.polygons:

  p.use_smooth=True

  for k in p.loop_indices:layer.data[k].uv=uv[mesh.loops[k].vertex_index]

 mesh.calc_loop_triangles()

 data[name]=[[round(k,6) for x,z,y in v for k in (x,y,-z)],[k for tri in mesh.loop_triangles for k in tri.vertices],[round(k,5) for ab in uv for k in ab]]

def trunk(a,t):

 r=(.17-.09*t+.085*(1-t)**12)*(1+.11*sin(5*a+3*t)+.055*sin(8*a-6*t))

 return r*cos(a)+.09*sin(5*t),t,r*sin(a)+.06*sin(9*t)

def apple(a,t):

 b=pi*t;r=.001+sin(b)**.76*(1-.1*cos(b))*(1+.034*cos(a*5)*cos(b)**2)

 return r*cos(a),.5-.5*cos(b)+.08*(1-t)**16-.125*t**15+.018*cos(5*a)*sin(b)**.5,r*sin(a)

def lock(a,t):

 r=.001+sin(pi*t)**.72

 return -.53+1.06*t,.13*sin(t*pi)+.22*r*cos(a)+.32*t,.26*r*sin(a)+.16*sin(t*pi)

def spoke(a,t):

 return .12+.86*t,.14*t*t+(.135-.08*sin(t*pi))*cos(a),.31+.09*sin(a)-.055*t

asset('Bark',11,6,trunk,(.23,.09,.04),(-3,0,0),2)

asset('Orchard',28,18,apple,(.8,.03,.008),(-1,0,0),.8)

asset('Sweep',8,9,lock,(.14,.055,.022),(1,0,0),1.5)

asset('Alloy',6,3,spoke,(.4,.48,.55),(2,0,0),1.4)



def sq(x,p):return math.copysign(abs(x)**p,x)

def cranium(a,t):

 b=pi*t; h=-cos(b); r=sin(b)**.78

 jaw=1-.185*max(0,-h)**1.4-.026*h*h

 x=.248*r*jaw*cos(a);y=.246*h

 z=.235*r*sin(a)+.032*max(0,-h)

 if sin(a)>0:

  def G(cx,cy,sx,sy):return math.exp(-((abs(x)-cx)/sx)**2-((y-cy)/sy)**2)

  z+=(.014*G(.118,-.042,.051,.037)-.012*G(.083,.022,.052,.029)+.011*G(.09,.066,.079,.023)+.018*G(0,-.16,.079,.042)+.009*G(0,-.062,.078,.05))*sin(a)

 return x,y,z

def nose(a,t):

 k=sin(t*pi)**.6

 return .029*k*(1.48-1.04*t)*cos(a),t*.115-.047,.222+.034*(1-t)+k*(.024+.019*(1-t)**3)*sin(a)+.009*math.exp(-((t-.21)/.17)**2)

def sleeve(a,t):

 r=(.94+.09*sin(6*t)+.038*cos(5*a+2*t)+.018*sin(9*a+4*t)+.034*math.exp(-((t-.052)/.029)**2))*(1 if t<.69 else max(.003,1-((t-.69)/.31)**2)**.5)

 return r*cos(a),t,r*sin(a)

def fillet(a,t):

 r=sin(pi*t)**.84; x=cos(a)*r

 return .066*x,.0155*(1-cos(pi*t))*(1-.29*x)+.001*r*sin(4*a),.029*r*(1-.34*x)*sin(a)+.004*x*x

def tomato(a,t):

 h=-cos(pi*t);r=sin(pi*t)**.82*(1+.069*cos(7*a+.24*h)*(.7+.3*h))

 return r*cos(a),.8*h-.17*t**15+.048*cos(7*a)*sin(pi*t)**.6*t,r*sin(a)

def citrus(a,t):

 r=sin(pi*t)**.91*(1+.009*cos(9*a+3*t))

 return r*cos(a),-.96*cos(t*pi)-.072*t**20+.034*(1-t)**16,r*sin(a)

def mirror(a,t):

 r=sin(pi*t)**.64

 return .071*r*sq(cos(a),.75),-.06*cos(pi*t),.109*r*sq(sin(a),.7)

def projector(a,t):

 r=sin(pi*t)**.4

 return .036*r*sq(cos(a),.55),.068*sq(-cos(pi*t),.75),.217*r*sq(sin(a),.57)

def wave(a,t):

 r=sin(pi*t)**.59

 return t-.5,.105*sin(pi*t)+.16*r*cos(a)+.24*t,-.21*r*sin(a)+.12*sin(pi*t)

asset('Portrait',48,34,cranium,(.65,.33,.19),(-3,2.7,1),3)

asset('Bridge',18,13,nose,(.74,.39,.28),(-1,2.7,1),6)

asset('Tailor',22,14,sleeve,(.13,.38,.44),(1,2.7,0),.69)

asset('Fillet',22,12,fillet,(.94,.54,.43),(3,2.7,0),12)

asset('Vine',21,12,tomato,(.8,.05,.024),(-3,5.4,1),.8)

asset('Valencia',18,12,citrus,(.92,.35,.02),(-1,5.4,1),.8)

asset('Mirror',14,8,mirror,(.48,.06,.03),(1,5.4,1),6)

asset('Projector',16,8,projector,(.09,.11,.14),(3,5.4,1),4)

asset('Wave',8,9,wave,(.3,.12,.02),(1,7.5,1),1.4)

for ar in bpy.context.screen.areas:

 if ar.type=='VIEW_3D':

  ar.spaces.active.shading.color_type='MATERIAL'

  ar.spaces.active.region_3d.view_location=(0,5,.6)

  ar.spaces.active.region_3d.view_distance=16





def pepper(a,t):

 h=sin(pi*t)**.48

 r=h*(.84+.19*t)*(.92+.108*cos(4*a+.38*t)+.032*sin(3*a+1.6*t))

 return r*cos(a),1.09*(1-cos(pi*t))-.31*t**10+.13*(1-t)**11+.078*cos(4*a)*h,r*sin(a)

def lockwave(a,t):

 r=(.004+sin(t*pi)**.55)*(.98+.08*sin(5*a+4*t))

 return .045*sin(10*t)+.064*cos(a)*r,.57*t-.36,.038*sin(12*t+2)+.055*sin(a)*r

def curl(a,t):

 r=.001+.034*sin(pi*t)**.63*(1+.09*sin(4*a-7*t))

 return .052*cos(9*t)+r*cos(a),.21*t-.08,.047*sin(9*t)+r*sin(a)

def cloth(a,t):

 r=.235+.024*(1-t)+.011*cos(6*a+t)*sin(t*pi)+.004*sin(17*a-4*t)+.048*t+.006*sin(30*t+3*sin(a*3))*(1-t)**2+.005*cos(9*a+3*t)+.009*sin(19*t+4*cos(a))*abs(cos(a))**5+.0035*cos(13*a-3*t)

 return r*cos(a),.027+.34*t+.006*sin(4*a)*(1-t),.8*r*sin(a)

def intake(a,t):

 r=sin(pi*t)**.27

 return .035*sq(cos(a),.54)*r,.102*sq(-cos(t*pi),.63),.517*sq(sin(a),.55)*r*(.91+.09*t)

asset('Bell',32,19,pepper,(.73,.09,.018),(-3,8,.1),.81)

asset('Cascade',12,20,lockwave,(.24,.135,.07),(-1,8,1),2.9)

asset('Ringlet',8,17,curl,(.085,.032,.017),(3,8,1),6)

asset('Cotton',48,20,cloth,(.045,.062,.082),(-2,10,0),3)

asset('Intake',20,6,intake,(.04,.05,.06),(2,10,.6),2.2)



def lip(a,t):

 x=2*t-1;r=sin(pi*t)**.65

 return x*.053,.011*x*x+.003*math.exp(-((abs(x)-.29)/.19)**2)+.009*r*cos(a),-.010*r*sin(a)-.009*x*x

def arch(a,t):

 r=sin(pi*t)**.58*(1.37-t)

 return -.052+.113*t,.014*sin(pi*t)-.005*t+.011*r*cos(a),-.008*r*sin(a)-.029*t*t

def stalk(a,t):

 r=(.003+.005*(1-t)**4)*(1+.14*sin(5*a+t))

 return .009*t*t+r*cos(a),.022*t,.003*sin(t*pi)+r*sin(a)

def blade(a,t):

 r=.001+sin(pi*t)**.65

 return .034*t,.004*sin(5*t)+.0015*r*cos(a)+.002*r*abs(sin(a)),.009*r*sin(a)

asset('Lip',8,16,lip,(.53,.17,.14),(-3,12,.5),13)

asset('Arch',7,12,arch,(.08,.035,.021),(-1,12,.5),13)

asset('Stem',10,7,stalk,(.12,.35,.024),(1,12,.5),38)

asset('Leaf',8,9,blade,(.06,.31,.018),(2,12,.5),40)



from mathutils import Vector

def strand(fn,w,h,up=(0,0,1)):

 def point(a,t):

  d=(Vector(fn(t+.0001))-Vector(fn(t-.0001))).normalized()

  x=d.cross(Vector(up)).normalized()

  z=x.cross(d)

  r=.002+sin(pi*t)**.56

  return Vector(fn(t))+r*(w*cos(a)*x+h*sin(a)*z)

 return point

def wavepath(t):

 u=max(0,(t-.56)/.44)

 return .027*sin(12*t+.5)*(1-.82*u),-.39+.683*t,.255+.028*sin(t*13+.2)*(1-u)-.225*u**2.45

def curtain(a,t):

 x,y,z=wavepath(t)

 r=(.001+sin(pi*t)**.42)*(.94+.049*cos(4*a+6*t)+.024*sin(8*a-5*t))

 return x+.048*cos(a)*r,y+.012*sin(a)*r*max(0,t-.6),z+.04*sin(a)*r

def lightline(a,t):

 x,y,z=curtain(1.34+.15*sin(t*7),t)

 return x+.00125*cos(a),y,z+.00125*sin(a)

def pant(a,t):

 r=.092+.012*t+.006*cos(6*a+.5*t)+.003*sin(5*a+13*t)+.004*cos(31*t+1.6*sin(a))*(1-t)**2+.004*cos(24*t+2*sin(3*a))*(.5+.5*cos(a))**3

 return r*cos(a),.325*t-.31+.004*cos(3*a)*(1-t),1.1*r*sin(a)

def lid(t):

 return .101*(t-.5),.022*sin(pi*t)+.007*t,.013*sin(pi*t)

asset('Eyelid',7,15,strand(lid,.005,.004),(.36,.16,.07),(-3,14,.6),14)

asset('Swell',13,24,curtain,(.21,.098,.047),(-1,14,.8),2.3)

asset('Denim',22,17,pant,(.55,.47,.32),(1,14,.95),3)

asset('Coil',8,25,strand(lambda t:(.044*cos(t*8.5),.18*t-.09,.045*sin(t*8.5)),.023,.017,(0,1,0)),(.11,.045,.018),(3,14,.7),6)

asset('Bangs',9,21,strand(lambda t:(.185*t-.09,.082*sin(t*pi)-.065*t,.039*sin(t*pi*1.45)),.029,.022),(.21,.089,.03),(-3,16,.6),6)

asset('Tress',5,26,lightline,(.45,.24,.11),(-1,16,1),2.5)



def fin(a,t):

 u=sin(a);v=cos(a)

 return .039+.027*(t-.34)**2+.004*v+.006*abs(u)**3,.394*t+.028*t**4*u,.113*u*(1+.11*t)

def pad(a,t):

 x=t*2-1;r=sin(pi*t)**.42

 return x*.09,.026*r*cos(a)-.038*abs(x)**2+.012*cos(x*pi),.024*r*sin(a)

def grip(a,t):

 r=sin(t*pi)**.43

 return .019*t+.021*r*cos(a),.08*t,.023*r*sin(a)+.014*t

def lens(a,t):

 return .012*cos(a)*(1+.04*sin(4*pi*t)),.006*t,.012*sin(a)*(1+.04*sin(4*pi*t))

asset('Wing',24,10,fin,(.83,.86,.9),(-3,18,0),3.9)

asset('Pad',16,22,pad,(.8,.82,.87),(-1,18,.6),8)

asset('Grip',12,9,grip,(.83,.86,.91),(1,18,.4),8)

asset('Optic',24,6,lens,(.1,.12,.19),(3,18,.5),42)



def wood(a,t):

 r=(.194-.119*t+.108*(1-t)**13)*(1+.15*cos(6*a+2*t)+.062*sin(11*a-5*t))

 return r*cos(a)+.048*sin(t*8),t,r*sin(a)+.047*(sin(t*7+2)-sin(2))

def limb(a,t):

 r=(.094-.073*t)*(1+.08*cos(5*a+t))

 return r*cos(a)+.115*sin(4*t)*t,t,r*sin(a)+.058*sin(6*t)

def thicket(a,t):

 r=sin(pi*t)**.77*(1+.15*sin(4*a+6*t)+.12*cos(7*a-3*t)+.044*cos(11*a+13*t))

 return r*cos(a),-.86*cos(pi*t)+.086*r*sin(5*a+7*t),r*sin(a)

def sprout(a,t):

 return .014*(1-t)*cos(a)+.045*t*t,.18*t,.003*sin(a)*(1-t)+.022*t*t

asset('Oak',16,10,wood,(.28,.14,.067),(-3,20,0),2.2)

asset('Bough',7,6,limb,(.24,.11,.036),(-1,20,0),1.7)

def crown(a,t):
 x,y,z=thicket(a,t)
 m=1+.13*sin(5*a+7*t)*sin(pi*t)+.066*cos(9*a-11*t)
 return x*m,y*(1+.08*cos(7*a)*sin(t*pi)),z*m
asset('Canopy',17,9,crown,(.25,.45,.057),(1,20,1),.91)

asset('BentBlade',4,3,sprout,(.34,.5,.08),(3,20,0),8)


def cuff(a,t):
 r=1+.023*cos(6*a)+.018*cos(2*pi*(t-.5))+.022*math.exp(-((t-.82)/.11)**2)
 return r*cos(a),t-.5,r*sin(a)
def seam(a,t):
 r=.332+.003*cos(5*a)+.003*sin(2*pi*t)
 return r*cos(a),.012*t+.006+.002*sin(4*a),.8*r*sin(a)
asset('Rib',24,7,cuff,(.3,.36,.51),(-2,23,.6),.83)
asset('Hem',44,4,seam,(.76,.72,.63),(1,23,.6),2.6)

def spire(a,t):
 r=(.04+sin(pi*t)**.52*(1.08-.64*t))*(1+.1*cos(6*a+15*t)+.066*sin(5*a+38*t)+.044*cos(11*a-45*t))
 return r*cos(a)+.19*t**3,5.7*t+.093*cos(7*a)*sin(pi*t),.93*r*sin(a)
def pebble(a,t):
 r=sin(pi*t)**.67*(1+.15*sin(a*3+1.4*t)+.06*cos(4*a-6*t))
 return r*cos(a),-.61*cos(pi*t)+.07*sin(a*3)*r+.13*r*cos(a),.8*r*sin(a)
def bloom(a,t):
 r=.005+.05*t**.77*(.83+.17*cos(6*a))
 return r*cos(a),.018*t*t+.008*cos(6*a)*t,r*sin(a)
def spear(a,t):
 r=sin(pi*t)**.65*(.021+.006*sin(42*t+3*a))
 return .04*t*t+r*cos(a),.225*t,.012*t+r*sin(a)
asset('Cypress',16,24,spire,(.074,.225,.066),(-3,26,0),1)
asset('RiverStone',9,6,pebble,(.43,.38,.29),(-1,26,.3),.73)
asset('Poppy',24,3,bloom,(.81,.056,.014),(1,26,.3),15)
asset('Lavender',8,16,spear,(.45,.22,.81),(3,26,.1),7)

def grassFan():
 v=[];uv=[];fs=[]
 for i in range(10):
  a=i*2.39996;d=.018+.068*(i%4)/3;h=.09+.124*((i*7)%11)/10
  for j in range(3):
   t=j/2;w=(.009+.004*(i%3))*(1-.985*t*t)
   for side in [-1,1]:
    r=d*(1+1.48*t*t);a+=.105*t
    v.append((r*cos(a)-w*side*sin(a),-r*sin(a)-w*side*cos(a),h*t))
    uv.append(((side+1)/2,t))
   k=len(v)-2
   if j:fs.extend([(k-2,k,k+1),(k-2,k+1,k-1)])
 mesh=bpy.data.meshes.new('Fescue');mesh.from_pydata(v,[],fs);mesh.update()
 ob=bpy.data.objects.new('Fescue',mesh);bpy.context.collection.objects.link(ob);ob.location=(-3,29,0);ob.scale=(6,6,6)
 mat=bpy.data.materials.new('Meadow green');mat.diffuse_color=(.24,.39,.055,1);mesh.materials.append(mat)
 data['Fescue']=[[round(k,6) for x,z,y in v for k in (x,y,-z)],[i for f in fs for i in f],[n for p in uv for n in p]]
grassFan()
def bush(a,t):
 r=sin(pi*t)**.76*(1+.13*sin(7*a+8*t)+.067*cos(11*a-5*t))
 return .38*r*cos(a),.22*(1-cos(pi*t))+.044*r*sin(5*a),.32*r*sin(a)
def daisy(a,t):
 r=.004+t*(.036+.015*cos(10*a))
 return r*cos(a),.009*t+.006*t*sin(a*5),r*sin(a)
def blossom(a,t):
 r=.004+.043*sin(pi*t*.52)*(.9+.14*cos(5*a))
 return r*cos(a),.041*t+.009*cos(5*a)*t,r*sin(a)
asset('Thicket',16,9,bush,(.12,.29,.035),(-1,29,0),2.4)
asset('Chamomile',40,2,daisy,(.99,.92,.7),(1,29,.5),16)
asset('CornRose',20,4,blossom,(.9,.04,.01),(3,29,.4),15)
bpy.context.preferences.filepaths.save_version=0

bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/parkside/Parkside24.blend'))

open('client/js/sculpt.js','w',encoding='utf8').write("""import * as T from 'three';

const shapes="""+json.dumps(data,separators=(',',':'))+""";

export function sculpt(id){

 const [v,i,u]=shapes[id],g=new T.BufferGeometry();

 g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('uv',new T.Float32BufferAttribute(u,2));

 g.setIndex(i);g.computeVertexNormals();

 const a=g.attributes.normal, stride=u.findIndex((k,i)=>i%2===0 && k===1)/2;

 if(stride>0) for(let k=0;k<a.count;k+=stride+1){

   const v=new T.Vector3().fromBufferAttribute(a,k).add(new T.Vector3().fromBufferAttribute(a,k+stride)).normalize();

   a.setXYZ(k,v.x,v.y,v.z);a.setXYZ(k+stride,v.x,v.y,v.z);

 }

 return g;

}

""")



