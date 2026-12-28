import bpy, math, numpy as np
from mathutils import Vector
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def G(v): # game (y up, -z fwd) -> blender (z up)
    v=np.asarray(v); return np.stack([v[:,0],-v[:,2],v[:,1]],1)
def UG(v): v=np.asarray(v); return np.stack([v[:,0],v[:,2],-v[:,1]],1)
def mesh(name,v,f,smooth=True):
    m=bpy.data.meshes.new(name); m.from_pydata(G(v).tolist(),[],[list(map(int,x)) for x in f]); m.update()
    o=bpy.data.objects.new(name,m); bpy.context.scene.collection.objects.link(o)
    if smooth: m.shade_smooth()
    return o
def shoot(path,views=((25,0),(115,0),(205,0)),target=(0,0,.95),dist=3.1,res=(520,900),lens=50,samples=24):
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=samples; s.cycles.use_denoising=False; s.render.resolution_x,s.render.resolution_y=res
    if not s.world: s.world=bpy.data.worlds.new('w')
    s.world.use_nodes=True; s.world.node_tree.nodes['Background'].inputs[0].default_value=(.42,.47,.55,1); s.world.node_tree.nodes['Background'].inputs[1].default_value=.7
    sun=bpy.data.objects.new('sun',bpy.data.lights.new('sun','SUN')); sun.data.energy=3; sun.data.angle=.1; sun.rotation_euler=(math.radians(50),0,math.radians(40)); s.collection.objects.link(sun)
    cam=bpy.data.objects.new('cam',bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera=cam; cam.data.lens=lens
    for i,(yaw,el) in enumerate(views):
        # yaw 0 looks at the front (game -z = blender +y)
        a=math.radians(yaw); d=Vector((math.sin(a)*math.cos(math.radians(el)),math.cos(a)*math.cos(math.radians(el)),math.sin(math.radians(el))))
        cam.location=Vector(target)+d*dist; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler()
        s.render.filepath=f'{path}{i}.png'; bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(sun); bpy.data.objects.remove(cam)
