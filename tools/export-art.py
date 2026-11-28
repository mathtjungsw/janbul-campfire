"""Run in Blender with the authored campfire scene open."""
import bpy
import json
import sys
from pathlib import Path
from mathutils import Vector

scene = bpy.data.scenes["Campfire mobile concept"]
bpy.context.window.scene = scene
for other in list(bpy.data.scenes):
    if other != scene:
        bpy.data.scenes.remove(other)
output = Path(sys.argv[sys.argv.index("--") + 1])
output.mkdir(parents=True, exist_ok=True)

groups = {
    "Forest": ("Spruce",),
    "Floor": ("Plane", "Forest gravel"),
    "Hearth": ("Hearth stone", "Charcoal bed"),
    "Wood": ("Split firewood", "Bark ridge", "Wood grain"),
}
selection = []
for label, prefixes in groups.items():
    for obj in scene.objects:
        obj.select_set(False)
    objects = [obj for obj in scene.objects if obj.type == "MESH" and obj.name.startswith(prefixes)]
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = label
    # Give the firewood group an origin at the centre of the fire.
    if label == "Wood":
        scene.cursor.location = (0, 0, 0)
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    selection.append(objects[0])

def match_part(name, position, size, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=position)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(bpy.data.materials[material])
    selection.append(obj)

match_part("Match stick", (-0.12, 0.06, 0.055), (0.55, 0.033, 0.034), "Cedar end grain")
match_part("Match head", (0.16, 0.06, 0.059), (0.058, 0.061, 0.050), "Black charcoal")

# Export solid materials. The app recreates the adjustable light and flame.
for material in bpy.data.materials:
    if not material.use_nodes or not material.node_tree:
        continue
    inputs = next((node.inputs for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if not inputs:
        continue
    for name in ("Base Color", "Normal"):
        for link in tuple(inputs[name].links):
            material.node_tree.links.remove(link)

for obj in scene.objects:
    obj.select_set(obj in selection)
bpy.ops.export_scene.gltf(filepath=str(output / "forest.glb"), export_format="GLB", use_selection=True, export_animations=False)

def gltf_coordinate(point):
    x, y, z = point
    return [x, z, -y]

eye = scene.camera.location
target = eye + scene.camera.rotation_euler.to_matrix() @ Vector((0, 0, -1)) * 8
camera = {"eye": gltf_coordinate(eye), "target": gltf_coordinate(target), "verticalFov": 44}
(output / "camera.json").write_text(json.dumps(camera), encoding="utf-8")
