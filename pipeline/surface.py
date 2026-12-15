"""Shared Cycles contact, curvature and thickness bake."""

import bpy, bmesh, json
import numpy as np


def bake(scene, D):
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for ob in scene.objects:
        me = ob.data
        bm = bmesh.new()
        bm.from_mesh(me)
        curve = me.attributes.new('Bend', 'FLOAT', 'POINT')
        # Inward ray distance through the local section, capped at 60 mm.
        from mathutils.bvhtree import BVHTree

        bvh = BVHTree.FromBMesh(bm)
        thickness = me.attributes.new('Section', 'FLOAT', 'POINT')
        curve = me.attributes['Bend']
        for v in bm.verts:
            dist = bvh.ray_cast(v.co - v.normal * 0.00002, -v.normal, 0.06)[3]
            thickness.data[v.index].value = (dist if dist is not None else 0.06) / 0.06
            curve.data[v.index].value = 0.5 + max(
                -0.5, min(0.5, sum(e.calc_face_angle_signed(0) for e in v.link_edges) * 0.55)
            )
        bm.free()
    bpy.ops.wm.save_as_mainfile(filepath=str(D / 'uv.blend'))
    target = bpy.data.images.new('Contact and edge bake', 4096, 4096, float_buffer=True)
    target.colorspace_settings.name = 'Non-Color'
    mats = sorted({m for o in scene.objects for m in o.data.materials}, key=lambda m: m.name)
    for i, m in enumerate(mats):
        m.use_nodes = True
        nodes, link = m.node_tree.nodes, m.node_tree.links.new
        nodes.clear()
        ao = nodes.new('ShaderNodeAmbientOcclusion')
        ao.samples = 12
        ao.inputs['Distance'].default_value = 0.047
        bend = nodes.new('ShaderNodeAttribute')
        bend.attribute_name = 'Bend'
        combine = nodes.new('ShaderNodeCombineXYZ')
        link(ao.outputs['AO'], combine.inputs[0])
        link(bend.outputs['Fac'], combine.inputs[1])
        depth = nodes.new('ShaderNodeAttribute')
        depth.attribute_name = 'Section'
        pack = nodes.new('ShaderNodeMath')
        pack.operation = 'MULTIPLY_ADD'
        link(depth.outputs['Fac'], pack.inputs[0])
        pack.inputs[1].default_value = 0.4 / (len(mats) + 1)
        pack.inputs[2].default_value = (i + 1) / (len(mats) + 1)
        link(pack.outputs[0], combine.inputs[2])
        em = nodes.new('ShaderNodeEmission')
        link(combine.outputs[0], em.inputs[0])
        link(em.outputs[0], nodes.new('ShaderNodeOutputMaterial').inputs[0])
        dest = nodes.new('ShaderNodeTexImage')
        dest.image = target
        nodes.active = dest
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 2
    scene.cycles.device = 'CPU'
    bpy.ops.object.bake(type='EMIT', margin=4, margin_type='EXTEND', use_clear=True)
    pixels = np.empty(4096 * 4096 * 4, 'f')
    target.pixels.foreach_get(pixels)
    ao, curve, ids, _ = pixels.reshape(4096, 4096, 4)[::-1].transpose(2, 0, 1)
    assert ao.max() > 0.85 and np.min(ao[ids > 0]) < 0.7
    np.savez(D / 'surface.npz', ao=ao, curve=curve, ids=ids)
    (D / 'materials.json').write_text(
        json.dumps({m.name: [*m.diffuse_color[:3], m.roughness, m.metallic] for m in mats})
    )
