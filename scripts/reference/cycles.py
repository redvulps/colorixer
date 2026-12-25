"""Renders the Studio scene in Blender Cycles, a path tracer that others have checked for years.

blender -b --factory-startup -P cycles.py -- jobs.json <threads>

Each job becomes <out>, raw linear RGB as 32-bit floats, top row first. `render.js` writes the jobs.
It reads them only from the folder it runs in.
"""

import json
import math
import os
import sys

import bpy
import numpy as np
import OpenImageIO as oiio
from mathutils import Vector

name, threads = sys.argv[sys.argv.index("--") + 1 :]
folder = os.path.realpath(os.getcwd())
path = os.path.realpath(name)
if not path.startswith(folder + os.sep):
    raise ValueError(f"{name} is not in {folder}")
BOUNCES = 64


def place(v):
    """The app has y up and Blender has z up"""
    return Vector((v[0], -v[2], v[1]))


def material(name):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    made.node_tree.nodes.clear()
    nodes = made.node_tree.nodes
    return made, nodes, made.node_tree.links, nodes.new("ShaderNodeOutputMaterial")


def matte(nodes, color):
    node = nodes.new("ShaderNodeBsdfDiffuse")
    node.inputs["Color"].default_value = (*color, 1)
    node.inputs["Roughness"].default_value = 0
    return node


def settings(scene, job):
    render = scene.render
    render.engine = "CYCLES"
    render.resolution_x, render.resolution_y = job["width"], job["height"]
    render.threads_mode, render.threads = "FIXED", int(threads)
    render.image_settings.file_format = "OPEN_EXR"
    render.image_settings.color_depth = "32"
    render.image_settings.color_mode = "RGB"
    render.filepath = f"{job['out']}.exr"
    scene.view_settings.view_transform = "Raw"
    cycles = scene.cycles
    cycles.device = "CPU"
    cycles.samples = job["samples"]
    # Nothing that trades truth for a cleaner picture
    cycles.use_adaptive_sampling = cycles.use_denoising = cycles.use_light_tree = False
    cycles.sample_clamp_direct = cycles.sample_clamp_indirect = cycles.blur_glossy = 0
    cycles.pixel_filter_type = "BOX"
    cycles.max_bounces = cycles.diffuse_bounces = cycles.glossy_bounces = BOUNCES
    cycles.transparent_max_bounces = cycles.min_light_bounces = BOUNCES


def add_sphere(job):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=512, ring_count=256, radius=1)
    sphere = bpy.context.object
    sphere.data.polygons.foreach_set("use_smooth", [True] * len(sphere.data.polygons))
    paint, nodes, links, out = material("paint")
    # Blender's own paint, not our formula rebuilt with nodes, so the material is checked as well
    skin = nodes.new("ShaderNodeBsdfPrincipled")
    skin.distribution = "MULTI_GGX"
    skin.inputs["Base Color"].default_value = (*job["base"], 1)
    skin.inputs["Roughness"].default_value = job["roughness"]
    skin.inputs["IOR"].default_value = job["ior"]
    skin.inputs["Metallic"].default_value = float(job["metal"])
    if "steps" in job:
        skin.subsurface_method = "RANDOM_WALK"
        skin.inputs["Subsurface Weight"].default_value = 1
        skin.inputs["Subsurface Radius"].default_value = job["steps"]
        skin.inputs["Subsurface Scale"].default_value = 1
    links.new(skin.outputs[0], out.inputs[0])
    sphere.data.materials.append(paint)


def add_floor(job):
    bpy.ops.mesh.primitive_plane_add(size=8000, location=(0, 0, -1))
    paint, nodes, links, out = material("floor")
    links.new(matte(nodes, job["floor"]).outputs[0], out.inputs[0])
    bpy.context.object.data.materials.append(paint)


def add_lamp(job):
    """A disc that shines on one side, and that other light goes through"""
    bpy.ops.mesh.primitive_circle_add(vertices=512, radius=job["lampRadius"], fill_type="NGON")
    lamp = bpy.context.object
    lamp.location = place(job["lampCenter"])
    lamp.rotation_mode = "QUATERNION"
    lamp.rotation_quaternion = (-lamp.location).to_track_quat("Z", "Y")
    lamp.visible_camera = False
    glow, nodes, links, out = material("lamp")
    glow.cycles.emission_sampling = "FRONT_BACK"
    light = nodes.new("ShaderNodeEmission")
    light.inputs[0].default_value = (*job["lamp"], 1)
    front = nodes.new("ShaderNodeMath")
    front.operation = "SUBTRACT"
    front.inputs[0].default_value = 1
    links.new(nodes.new("ShaderNodeNewGeometry").outputs["Backfacing"], front.inputs[1])
    links.new(front.outputs[0], light.inputs[1])
    both = nodes.new("ShaderNodeAddShader")
    links.new(light.outputs[0], both.inputs[0])
    links.new(nodes.new("ShaderNodeBsdfTransparent").outputs[0], both.inputs[1])
    links.new(both.outputs[0], out.inputs[0])
    lamp.data.materials.append(glow)


def add_sky(scene, job):
    scene.world = bpy.data.worlds.new("sky")
    scene.world.use_nodes = True
    nodes = scene.world.node_tree.nodes
    nodes.clear()
    sky = nodes.new("ShaderNodeBackground")
    sky.inputs[0].default_value = (*job["sky"], 1)
    out = nodes.new("ShaderNodeOutputWorld")
    scene.world.node_tree.links.new(sky.outputs[0], out.inputs[0])


def add_camera(scene, job):
    lens = bpy.data.cameras.new("camera")
    lens.sensor_fit = "HORIZONTAL"
    lens.angle = 2 * math.atan(job["width"] / 2 / job["focal"])
    lens.clip_end = 1e5
    scene.camera = bpy.data.objects.new("camera", lens)
    scene.collection.objects.link(scene.camera)
    scene.camera.location = place(job["camera"])
    scene.camera.rotation_mode = "QUATERNION"
    scene.camera.rotation_quaternion = (-scene.camera.location).to_track_quat("-Z", "Y")


with open(path) as file:
    jobs = json.load(file)
for job in jobs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    settings(scene, job)
    add_sphere(job)
    add_floor(job)
    if any(job["lamp"]):
        add_lamp(job)
    add_sky(scene, job)
    add_camera(scene, job)
    bpy.ops.render.render(write_still=True)
    picture = oiio.ImageInput.open(scene.render.filepath)
    np.asarray(picture.read_image(0, 0, 0, 3, "float"), dtype=np.float32).tofile(job["out"])
    picture.close()
