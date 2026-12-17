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
 jaw=1-.19*max(0,-h)**1.18
 x=.248*r*jaw*cos(a);y=.246*h
 z=.235*r*sin(a)+.027*max(0,-h)
 if sin(a)>0:
  def G(cx,cy,sx,sy):return math.exp(-((abs(x)-cx)/sx)**2-((y-cy)/sy)**2)
  z+=(.013*G(.118,-.042,.051,.037)-.012*G(.083,.022,.052,.029)+.011*G(.09,.066,.079,.023)+.018*G(0,-.139,.088,.05)+.009*G(0,-.062,.078,.05))*sin(a)
 return x,y,z
def nose(a,t):
 k=sin(t*pi)**.6
 return .032*k*(1.35-.91*t)*cos(a),t*.115-.047,.222+.035*(1-t)+k*.025*sin(a)
def sleeve(a,t):
 r=(.94+.09*sin(6*t)+.045*cos(5*a+2*t))*(1 if t<.69 else max(.003,1-((t-.69)/.31)**2)**.5)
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
asset('Portrait',32,23,cranium,(.65,.33,.19),(-3,2.7,1),3)
asset('Bridge',10,8,nose,(.74,.39,.28),(-1,2.7,1),6)
asset('Tailor',14,9,sleeve,(.13,.38,.44),(1,2.7,0),.69)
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
 r=h*(.84+.19*t)*(.92+.087*cos(4*a+.38*t))
 return r*cos(a),1.09*(1-cos(pi*t))-.31*t**10+.13*(1-t)**11+.078*cos(4*a)*h,r*sin(a)
def lockwave(a,t):
 r=.004+sin(t*pi)**.55
 return .045*sin(10*t)+.064*cos(a)*r,.57*t-.36,.038*sin(12*t+2)+.055*sin(a)*r
def curl(a,t):
 r=.003+.035*sin(pi*t)**.48
 return .048*cos(8*t)+r*cos(a),.21*t-.08,.046*sin(8*t)+r*sin(a)
def cloth(a,t):
 r=.235+.024*(1-t)+.011*cos(6*a+t)*sin(t*pi)+.004*sin(17*a-4*t)+.048*t
 return r*cos(a),.027+.34*t+.006*sin(4*a)*(1-t),.8*r*sin(a)
def intake(a,t):
 r=sin(pi*t)**.27
 return .035*sq(cos(a),.54)*r,.102*sq(-cos(t*pi),.63),.517*sq(sin(a),.55)*r*(.91+.09*t)
asset('Bell',24,14,pepper,(.73,.09,.018),(-3,8,.1),.81)
asset('Cascade',7,16,lockwave,(.24,.135,.07),(-1,8,1),2.9)
asset('Ringlet',7,15,curl,(.085,.032,.017),(3,8,1),6)
asset('Cotton',32,7,cloth,(.045,.062,.082),(-2,10,0),3)
asset('Intake',20,6,intake,(.04,.05,.06),(2,10,.6),2.2)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('Motion24.blend'))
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
