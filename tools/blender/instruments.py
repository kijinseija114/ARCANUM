"""Build the workshop instruments in an isolated Blender background session.

blender --background --factory-startup --python-exit-code 1 --python tools/blender/instruments.py
"""

from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


if not bpy.app.background:
    raise RuntimeError("Run in background mode, outside an interactive project.")

output = Path(__file__).resolve().parents[2] / "src/rendering/assets/instruments.glb"
output.parent.mkdir(parents=True, exist_ok=True)
scene = bpy.data.scenes.new("ARCANUM")
bpy.context.window.scene = scene
scene.unit_settings.system = "METRIC"


def material(name, rgb, metallic, roughness, glow=0.0):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    inputs = mat.node_tree.nodes.get("Principled BSDF").inputs
    inputs["Base Color"].default_value = (*rgb, 1)
    inputs["Metallic"].default_value = metallic
    inputs["Roughness"].default_value = roughness
    inputs["Emission Color"].default_value = (1, 1, 1, 1)
    inputs["Emission Strength"].default_value = glow
    return mat


blue = material("Midnight enamel", (.027, .066, .127), .26, .34)
steel = material("Blued steel", (.116, .179, .248), .84, .32)
gold = material("Chased brass", (.88, .491, .128), .88, .26)
opal = material("Opal inlay", (.51, .49, .45), .08, .22, .92)
scale = material("Pressure scale", (.033, .06, .09), .22, .35, .42)
materials = [blue, steel, gold, opal, scale]


class Instrument:
    def __init__(self):
        self.vertices, self.faces, self.slots = [], [], []
        self.transform = Matrix.Identity(3)

    def face(self, points, mat):
        start = len(self.vertices)
        self.vertices.extend(self.transform @ Vector(p) for p in points)
        self.faces.append(list(range(start, len(self.vertices))))
        self.slots.append(materials.index(mat))

    def turn(self, profile, mat, sides=8, phase=0, center=(0, 0), outline=None):
        """Sweep a radial cross-section. Outer wall runs bottom to top."""
        if outline is None:
            outline = [(cos(tau * i / sides + phase), sin(tau * i / sides + phase))
                       for i in range(sides)]
        loops = [[(center[0] + r * x, center[1] + r * y, z) for x, y in outline]
                 for r, z in profile]
        for a, b in zip(loops, loops[1:]):
            for i in range(len(outline)):
                self.face([a[i-1], a[i], b[i], b[i-1]], mat)
        return loops

    def build(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for mat in materials:
            mesh.materials.append(mat)
        for poly, slot in zip(mesh.polygons, self.slots):
            poly.material_index = slot
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        obj.select_set(True)


# Dimensions are normalized by the collider's half extent. Outer edges touch
# the unit cube. Dial faces stay within it, including their raised centre.
box = Instrument()
square = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
shell = box.turn([(.91, -.95), (.95, -.91), (.95, .91), (.91, .95)], blue, outline=square)
box.face(shell[0][::-1], blue)
box.face(shell[-1], blue)
for angle, axis in [(0, "X"), (pi, "X"), (pi/2, "X"), (-pi/2, "X"), (pi/2, "Y"), (-pi/2, "Y")]:
    box.transform = Matrix.Rotation(angle, 3, axis)
    # Mitred frame, recessed plate, engraved double bezel and a faceted lens.
    box.turn([(.973, .923), (.94, .994), (.87, .994), (.828, .948)], steel, outline=square)
    box.turn([(.916, 1), (.885, 1)], gold, outline=square)
    box.turn([(.823, .948), (.804, .973), (.779, .973), (.76, .948)], gold, outline=square)
    box.turn([(.735, .946), (.694, .986), (.631, .986), (.594, .95)], gold, 16, pi/16)
    box.turn([(.69, .988), (.645, .988)], opal, 16, pi/16)
    box.turn([(.57, .959), (.454, .959)], scale, 32)
    box.turn([(.443, .95), (.411, .986), (.385, .986), (.356, .95)], steel, 16)
    star = [(cos(i*pi/4) * (1 if i % 2 == 0 else .38),
             sin(i*pi/4) * (1 if i % 2 == 0 else .38)) for i in range(8)]
    lens = box.turn([(.411, .95), (.348, .981), (.145, 1)], gold, outline=star)
    box.face(lens[-1], opal)
    for x, y in square:
        rivet = box.turn([(.129, .947), (.106, .982), (.057, .982), (.048, .956)],
                         gold, 6, center=(x*.628, y*.628))
        box.face(rivet[-1], steel)
box.build("Dynamometer")

# Two pierced crowns and a collar surround the blue crystal. Use Rapier's
# octagonal cross-section and taper, including the two axial tips.
cradle = Instrument()
height = 1.275 / .76
for angle in (0, pi):
    cradle.transform = Matrix.Rotation(angle, 3, "X")
    cradle.turn([(.94, .29), (.987, .323), (.99, .37), (1, .46), (.933, .53), (.85, .54)], gold)
    cradle.turn([(.99, .358), (1, .385), (1, .43), (.99, .45)], steel)
    cradle.turn([(.93, .223), (.986, .225), (.986, .26), (.93, .263)], opal)
    cradle.turn([(.256, 1.295), (.286, 1.323), (.260, 1.36), (.196, 1.36)], gold)
    rim = cradle.turn([(.167, 1.444), (.17, 1.46)], gold)[-1]
    for i in range(8):
        cradle.face([rim[i-1], rim[i], (0, 0, height)], gold)
    for i in range(8):
        cradle.transform = Matrix.Rotation(angle, 3, "X") @ Matrix.Rotation(i*pi/4, 3, "Z")
        # Fluted meridian ribs with a suspended, diamond-shaped opal.
        left, peak, right = (.94, -.104, .442), (.997, 0, .46), (.94, .104, .442)
        bottom = (.972, 0, .024)
        top = (.281, 0, 1.335)
        cradle.face([left, peak, top], gold)
        cradle.face([peak, right, top], gold)
        cradle.face([bottom, peak, left], gold)
        cradle.face([bottom, right, peak], gold)
        if i % 2 == 0:
            cradle.face([(.977, 0, 0), (.945, .057, .125), (.974, 0, .298),
                         (.945, -.057, .125)], opal)
cradle.build("Meridian")

bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", use_active_scene=True, use_selection=True,
                          export_yup=True, export_animations=False, export_texcoords=False)
