"""Adapt a clothed KKS MotionQA FBX and its named PNGs for ARCANUM.

Run in a separate background Blender, never from an open artist session.
See docs/KKS.md. No animation, camera, scene metadata or external references.
"""
from pathlib import Path
import sys

import bpy


def convert(source, textures, target):
    if not bpy.app.background:
        raise RuntimeError("Run with blender --background")
    if not source.is_file() or source.suffix.lower() != ".fbx":
        raise ValueError("Expected a MotionQA FBX")
    if target.exists() or target.suffix.lower() != ".glb":
        raise ValueError("Choose an unused .glb output path")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(source), use_anim=False, use_image_search=False)
    rigs = [ob for ob in bpy.context.scene.objects if ob.type == "ARMATURE"]
    if len(rigs) != 1:
        raise ValueError("Expected one rig")
    rig = rigs[0]
    rig.data.pose_position = "REST"
    names = {"hips", "spine01", "head"}
    names.update(joint + "_" + side for side in ("L", "R")
                 for joint in ("arm00", "forearm01", "hand", "thigh00", "leg01", "foot"))
    if any("cf_j_" + name not in rig.data.bones for name in names):
        raise ValueError("Incompatible KKS bones")
    meshes = [ob for ob in bpy.context.scene.objects if ob.type == "MESH"]
    if not meshes or any(ob.find_armature() != rig or not ob.data.uv_layers for ob in meshes):
        raise ValueError("Expected skinned meshes with UVs")

    # MotionQA's FBX omits the Blender emission node graph. Recreate glTF PBR
    # inputs from matching baked layers, respecting the source alpha cutout.
    materials = {slot.material for ob in meshes for slot in ob.material_slots}
    for mat in materials:
        filename = (textures / (mat.name + ".png")).resolve()
        if filename.parent != textures or not filename.is_file():
            raise ValueError("Missing matching texture for " + mat.name)
        mat.use_nodes = True
        graph = mat.node_tree
        graph.nodes.clear()
        image = graph.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(str(filename))
        surface = graph.nodes.new("ShaderNodeBsdfPrincipled")
        surface.inputs["Roughness"].default_value = 0.83
        output = graph.nodes.new("ShaderNodeOutputMaterial")
        graph.links.new(image.outputs["Color"], surface.inputs["Base Color"])
        graph.links.new(surface.outputs["BSDF"], output.inputs["Surface"])
        if not any(k in mat.name.lower() for k in ("cf_m_body", "cf_m_face", "cf_m_panst", "cf_m_shoes")):
            graph.links.new(image.outputs["Alpha"], surface.inputs["Alpha"])
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.4

    target.parent.mkdir(exist_ok=True, parents=True)
    result = bpy.ops.export_scene.gltf(
        filepath=str(target), export_format="GLB", export_animations=False,
        export_yup=True, export_skins=True, export_rest_position_armature=True,
        export_extras=False, export_cameras=False, export_lights=False,
    )
    if "FINISHED" not in result:
        raise RuntimeError("glTF export failed")
    print(f"{len(meshes)} meshes, {len(materials)} materials, {len(rig.data.bones)} bones")


if __name__ == "__main__":
    convert(*(Path(arg).resolve() for arg in sys.argv[sys.argv.index("--") + 1:]))
