"""node tools/check-fbx.cjs /tmp/test.fbx
blender -b --factory-startup --python-exit-code 1 -P tools/check-fbx-blender.py -- /tmp/test.fbx
"""
import sys
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
assert bpy.ops.import_scene.fbx(filepath=sys.argv[-1]) == {'FINISHED'}
objects = bpy.context.scene.objects
assert len(objects) == 2
for name, triangles, top in [('Wood', 12, 1), ('Leaves', 4, 2.5)]:
    obj = objects[name]
    mesh = obj.data
    assert len(mesh.polygons) == triangles
    assert mesh.uv_layers and not mesh.color_attributes and mesh.materials
    assert mesh.has_custom_normals
    height = max((obj.matrix_world @ v.co).z for v in mesh.vertices)
    assert abs(height - top) < 1e-5, (name, height)
print('FBX geometry, axis, units, UV and materials without vertex colors OK')
