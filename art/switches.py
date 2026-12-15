"""Render the four key illustrations independently with Blender 4.3 (bpy)."""
import bpy as b
import math, os, sys
from mathutils import Vector
from pathlib import Path
from math import pi, sin, cos
from PIL import Image

ROOT=Path(__file__).resolve().parent.parent
def material(name,hexcol,metal=0,rough=.34,glass=0,noise=0,coat=.16):
    m=b.data.materials.new(name)
    m.use_nodes=True
    nodes=m.node_tree.nodes
    shader=nodes.get('Principled BSDF')
    rgb=tuple((int(hexcol[i:i+2],16)/255)**2.2 for i in (0,2,4))
    for key,value in (('Base Color',(*rgb,1)),('Metallic',metal),('Roughness',rough),('Coat Weight',coat),('Transmission Weight',glass),('IOR',1.48)):
        shader.inputs[key].default_value=value
    if noise:
        bump=nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=noise
        bump.inputs['Distance'].default_value=.014
        texture=nodes.new('ShaderNodeTexNoise')
        texture.inputs['Scale'].default_value=170
        texture.inputs['Detail'].default_value=2
        m.node_tree.links.new(texture.outputs['Fac'],bump.inputs['Height'])
        m.node_tree.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    return m

def setup():
    b.ops.wm.read_factory_settings(use_empty=True)
    global scene,objects
    scene=b.context.scene
    scene.world=b.data.worlds.new("Softbox")
    scene.world.use_nodes=True
    bg=scene.world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value=(.74,.77,1,1)
    bg.inputs[1].default_value=.56
    scene.render.engine='CYCLES'
    scene.cycles.samples=48
    scene.cycles.max_bounces=10
    scene.cycles.transmission_bounces=8
    scene.cycles.use_denoising=True
    scene.render.film_transparent=True
    scene.render.resolution_x=800
    scene.render.resolution_y=960
    scene.render.resolution_percentage=100
    scene.render.threads_mode='FIXED'
    scene.render.threads=9
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGBA'
    objects=[]
def shade(ob,m,bevel=0,smooth=True):
    ob.data.materials.append(m)
    if bevel:
        mod=ob.modifiers.new("Bevel","BEVEL")
        mod.width=bevel
        mod.segments=4
        mod.harden_normals=True
    if smooth:
        for f in ob.data.polygons:f.use_smooth=True
        ob.modifiers.new("Normals","WEIGHTED_NORMAL")
    objects.append(ob)
    return ob
def box(x,y,z,w,d,h,m,r=.03):
    b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    ob=b.context.object
    ob.dimensions=(w,d,h)
    b.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return shade(ob,m,r)
def cyl(x,y,z,rad,h,m,r=.012):
    b.ops.mesh.primitive_cylinder_add(vertices=64,radius=rad,depth=h,location=(x,y,z))
    return shade(b.context.object,m,r)
def ringstack(layers,m):
    verts=[]; faces=[]; N=13
    for z,half,r in layers:
        for i in range(4):
            t=i*pi/2
            for j in range(N):
                u=t+pi/2*j/(N-1)
                x=(half-r)*(1 if i in (0,3) else -1)+r*cos(u)
                y=(half-r)*(1 if i in (0,1) else -1)+r*sin(u)
                verts.append((x,y,z))
    S=4*N
    for i in range(len(layers)-1):
        for j in range(S):
            k=(j+1)%S
            faces.append((i*S+j,i*S+k,(i+1)*S+k,(i+1)*S+j))
    faces+=[tuple(reversed(range(S))),tuple(range(len(verts)-S,len(verts)))]
    mesh=b.data.meshes.new('injection mold')
    mesh.from_pydata(verts,[],faces)
    ob=b.data.objects.new('profile',mesh)
    b.context.collection.objects.link(ob)
    shade(ob,m,0,False)
    for f in list(ob.data.polygons)[:-2]: f.use_smooth=True
    return ob
def light(pos,power,size,col,sy=None):
    b.ops.object.light_add(type='AREA',location=pos)
    ob=b.context.object
    ob.rotation_euler=(Vector((0,0,1.25))-ob.location).to_track_quat('-Z','Y').to_euler()
    ob.data.energy=power
    ob.data.size=size
    if sy:ob.data.shape='RECTANGLE';ob.data.size_y=sy
    ob.data.color=col
def make(letter,angle):
    setup()
    left=letter in 'AW'
    cap=material('PBT',dict(A='5b40fb',D='00b8ad',W='267bfc',S='f06599')[letter],rough=.41,noise=.26,coat=.07)
    white=material('Legend','ffffff',rough=.4)
    white.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value=(1,1,1,1)
    white.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=.24
    crystal=material('Polycarbonate','c8d5ff' if left else 'c4f7fc',rough=.115,glass=.9,coat=.36)
    frost=material('Base','9d9fc9' if left else '97c8ce',metal=.24,rough=.22,glass=.34)
    stem=material('Stem','4330c6' if left else '008d8d',rough=.27)
    metal=material('Steel','8c8eae',.86,.24)
    plate=material('Underlying','403866' if left else '295572',metal=.44,rough=.25)
    gold=material('Brass','efa142',metal=.86,rough=.24)
    # Molded socket, contact pins, bottom lip, spring and transparent shell
    for x,y in [(-.46,-.21),(.37,.31)]:
        box(x,y,.11,.077,.055,.31,gold,.012)
    cyl(0,0,.10,.18,.275,plate)
    box(0,0,.326,1.38,1.38,.265,plate,.066)
    box(0,0,.47,1.59,1.59,.164,frost,.052)
    box(0,0,.58,1.615,1.615,.115,crystal,.019)
    for i in [-1,1]:
        for j in [-1,1]:
            box(.539*i,.539*j,.738,.23,.22,.37,crystal,.036)
            box(.62*i,.735*j,.45,.134,.155,.25,crystal,.024)
            box(i*.396,.672*j,.54,.146,.11,.216,metal,.018)
        for j in range(-1,2):
            box(.705*i,j*.33,.51,.016,.182,.049,plate,.004)
        box(.72*i,0,.45,.126,.51,.176,plate,.025)
        box(.76*i,0,.661,.063,.47,.31,crystal,.02)
        box(0,.746*i,.70,.68,.063,.23,crystal,.02)
        box(0,.762*i,.701,.50,.063,.077,frost,.01)
    cyl(0,0,.83,.272,.6,stem)
    for i in range(6):
        b.ops.mesh.primitive_torus_add(major_radius=.365,minor_radius=.029,major_segments=48,minor_segments=8,location=(0,0,.60+i*.079))
        shade(b.context.object,gold if i==0 else metal)
    ringstack([(.597,.727,.072),(.629,.745,.07),(.72,.725,.079),(.994,.568,.096),(1.022,.516,.11)],crystal)
    box(0,0,1.026,.89,.83,.096,crystal,.045)
    box(0,0,1.074,.59,.59,.154,stem,.044)
    box(0,0,1.238,.65,.204,.342,stem,.027)
    box(0,0,1.238,.204,.65,.342,stem,.027)
    start=len(objects)
    # Rounded custom keycap profile with a shallow dish
    ringstack([(1.435,.967,.122),(1.44,.989,.134),(1.454,.999,.14),(1.50,1,.14),
      (1.89,.931,.148),(2.106,.88,.16),(2.16,.854,.169),(2.188,.812,.173),
      (2.198,.76,.165),(2.196,.692,.168),(2.188,.608,.17),(2.18,.54,.166),(2.172,.43,.131),(2.168,.337,.105)],cap)
    b.ops.object.text_add(location=(0,.012,2.171))
    font=b.context.object
    font.data.body=letter
    font.data.font=b.data.fonts.load('C:/Windows/Fonts/arialbd.ttf')
    font.data.align_x='CENTER';font.data.align_y='CENTER'
    font.data.extrude=.004
    font.data.size=1.22 if letter=='W' else 1.43
    font.data.materials.append(white)
    objects.append(font)
    for ob in objects:
        ob.rotation_euler.z=math.radians(angle)
        ob.location=Vector((cos(math.radians(angle))*ob.location.x-sin(math.radians(angle))*ob.location.y,sin(math.radians(angle))*ob.location.x+cos(math.radians(angle))*ob.location.y,ob.location.z))
    b.ops.object.camera_add(location=(0,-10,7.65))
    cam=b.context.object
    cam.rotation_euler=(Vector((0,0,1.21))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type='ORTHO'
    cam.data.ortho_scale=3.68
    scene.camera=cam
    light((-3.5,-3.8,7.8),620,5.8,(1,.97,1))
    light((4,2.4,5.1),430,4,(.82,.88,1),1)
    light((-4,.8,1.9),185,2,(.74,.82,1),.6)
    light((2,-4,2.2),38,4,(.8,.83,1))
    for part,sub in [('base',objects[start:]),('cap',objects[:start])]:
        for ob in objects: ob.visible_camera=ob not in sub
        scene.render.filepath=str(ROOT/'art'/(letter+part+'.png'))
        b.ops.render.render(write_still=True)
        img=Image.open(scene.render.filepath)
        img.save(ROOT/'assets'/(letter+part+'.webp'),quality=96,method=6)
        os.remove(scene.render.filepath)
for key in (sys.argv[1:] or 'ADWS'):
    make(key,-21)

