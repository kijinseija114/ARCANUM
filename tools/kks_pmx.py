"""Read an existing KKBP 5.02 neutral export. No KKS or Blender instance is opened."""
import argparse
import hashlib
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image


class Model:
    def __init__(self, directory):
        self.directory = directory
        stream = io.BytesIO((directory / 'model.pmx').read_bytes())
        read = stream.read

        def one(fmt='i'):
            return struct.unpack('<' + fmt, read(struct.calcsize('<' + fmt)))[0]

        def text():
            return read(one()).decode('utf-16-le')

        assert read(4) == b'PMX ' and one('f') == 2.0
        enc, uv, vi, ti, mi, bi, di, ri = read(one('B'))
        assert enc == 0 and uv == 3
        for _ in range(4):
            text()
        n = one()
        self.vertices = np.empty((n, 8), 'f')
        self.joints = np.zeros((n, 4), 'i')
        self.weights = np.zeros((n, 4), 'f')
        for i in range(n):
            self.vertices[i] = struct.unpack('<8f', read(32))
            read(16 * uv)
            mode = one('B')
            count = [1, 2, 4][mode]
            self.joints[i, :count] = np.frombuffer(read(bi * count), f'<i{bi}')
            if count == 4:
                self.weights[i] = struct.unpack('<4f', read(16))
            else:
                weight = one('f') if count == 2 else 1
                self.weights[i, :2] = weight, 1 - weight
            read(4)
        self.tris = np.frombuffer(read(one() * vi), f'<u{vi}').reshape(-1, 3)
        textures = [text() for _ in range(one())]
        self.sections = []
        start = 0
        for _ in range(one()):
            name, _ = text(), text()
            read(65)
            tex = int.from_bytes(read(ti), 'little', signed=True)
            read(ti + 1)
            read(1 if one('B') else ti)
            text()
            count = one() // 3
            self.sections.append((name, textures[tex] if tex >= 0 else '', self.tris[start:start+count]))
            start += count
        assert start == len(self.tris)
        self.bones = []
        for _ in range(one()):
            name, _ = text(), text()
            point = np.array(struct.unpack('<3f', read(12)))
            parent = int.from_bytes(read(bi), 'little', signed=True)
            self.bones.append((name, point, parent))
            read(4)
            flags = one('H')
            read(bi if flags & 1 else 12)
            if flags & 0x300:
                read(bi + 4)
            if flags & 0x400:
                read(12)
            if flags & 0x800:
                read(24)
            if flags & 0x2000:
                read(4)
            assert not flags & 32, 'Export T-pose without MMD IK'
        self.morphs = {}
        for _ in range(one()):
            name, _ = text(), text()
            read(1)
            kind, count = one('B'), one()
            if kind == 1:
                self.morphs[name] = np.frombuffer(read((vi+12)*count), [('id', f'<u{vi}'), ('d', '<3f')])
            elif kind == 0:
                read((di+4)*count)
            else:
                raise ValueError('Unexpected morph ' + str(kind))


class Glb:
    def __init__(self):
        self.doc = dict(asset={'version': '2.0'}, scene=0, scenes=[dict(nodes=[0])],
                        nodes=[], meshes=[], skins=[], materials=[], textures=[], images=[],
                        accessors=[], bufferViews=[])
        self.blob = bytearray()

    def view(self, data):
        views = self.doc['bufferViews']
        views.append(dict(buffer=0, byteOffset=len(self.blob), byteLength=len(data)))
        self.blob.extend(data)
        self.blob.extend(bytes(-len(data) % 4))
        return len(views) - 1

    def attribute(self, values, kind='f', bounds=False):
        a = np.asarray(values, dtype=kind)
        dim = a.shape[1] if a.ndim == 2 else 1
        shape = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}[dim]
        info = dict(bufferView=self.view(a.tobytes()), count=len(a), type=shape,
                    componentType=5126 if kind == 'f' else 5123)
        if bounds:
            info.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        self.doc['accessors'].append(info)
        return len(self.doc['accessors']) - 1

    def texture(self, path, resolution=512):
        # Limit GPU memory. The source has a separate 2K atlas for each lock.
        index = len(self.doc['images'])
        data = io.BytesIO()
        with Image.open(path) as image:
            image.thumbnail((resolution, resolution), Image.Resampling.LANCZOS)
            masked = 'A' in image.getbands() and image.getchannel('A').getextrema()[0] < 255
            image.save(data, 'PNG')
        self.doc['images'].append(dict(mimeType='image/png', bufferView=self.view(data.getvalue())))
        self.doc['textures'].append(dict(source=index))
        return index, masked

    def write(self, output):
        self.doc['buffers'] = [dict(byteLength=len(self.blob))]
        js = json.dumps(self.doc, separators=(',', ':'), allow_nan=False).encode()
        js += b' ' * (-len(js) % 4)
        output.parent.mkdir(parents=True, exist_ok=True)
        with output.open('xb') as file:
            file.write(struct.pack('<4sIII4s', b'glTF', 2, len(js)+len(self.blob)+28, len(js), b'JSON'))
            file.write(js)
            file.write(struct.pack('<I4s', len(self.blob), b'BIN\0'))
            file.write(self.blob)


def studio_layers(directory, model, layers):
    """Read only the current export's material bindings. Share identical data maps."""
    data = json.loads((directory / 'KK_MaterialData.json').read_text('utf-8-sig'))
    records = {entry['MaterialName']: entry for entry in data}
    shared = {}

    def mask(path):
        key = hashlib.sha256(path.read_bytes()).digest()
        if key not in shared:
            shared[key] = len(layers)
            layers.append(model.texture(path)[0])
        return shared[key]

    def surface(folder, name):
        record = records[name]
        colors = {}
        for prop in record['ShaderPropNames']:
            label, kind, index = prop.split(' ')
            if kind == 'Color':
                color = record['ShaderPropColorValues'][int(index)]
                colors[label] = [color[ch] for ch in 'rgba']
        result = {}
        if '_ShadowColor' in colors:
            result['shade'] = colors['_ShadowColor']
        if name == 'cf_m_face_00':
            result['detail'] = 0
        elif name == 'cf_m_eyeline_00_up':
            # These two original slots share the same triangles and UVs.
            result['lashShadow'] = mask(directory / 'cf_m_eyeline_kage_MT_CT.png')
        elif (folder / (name + '_DM.png')).exists():
            result['detail'] = mask(folder / (name + '_DM.png'))
        if 'main_hair' in record['ShaderName']:
            result.update(hair=mask(folder / (name + '_CM.png')), root=colors['_Color'],
                          tips=colors['_Color3'], line=colors['_LineColor'])
        if name.startswith(('cf_m_eyeline', 'cf_m_mayuge')):
            result['tint'] = colors['_Color']
        return result
    return surface


def convert(directory, output, studio=True):
    # Only the existing neutral model and its matching, dressed coordinate.
    outfit = directory / 'Outfit 04'
    for folder, expected in [
        (directory, 'e14c04ff1bb8cb4d0424ea731c120b28ca66812b067d5919ef0c86c29b1ef427'),
        (outfit, '04d8e55528ff03a6a3548359b8fed36d4d34c2bd3d4692434b62728ffd45cbbb'),
    ]:
        if hashlib.sha256((folder / 'model.pmx').read_bytes()).hexdigest() != expected:
            raise ValueError('Expected the matching Elaina KKBP 5.02 export and Outfit 04')
    base, clothes = Model(directory), Model(outfit)
    assert len(base.bones) == len(clothes.bones)
    for (name, point, parent), (other, location, idx) in zip(base.bones, clothes.bones):
        assert name == other and parent == idx and np.allclose(location, point)
    info = json.loads((directory / 'KK_CharacterInfoData.json').read_text('utf-8-sig'))[0]
    assert info['Name'] == 'ireina'
    model = Glb()
    # Reflect Z and winding for glTF. PMX UV coordinates already start at the top.
    basis = np.array([1, 1, -1])
    sole = min(clothes.vertices[tri, 1].min() for name, _, tri in clothes.sections if 'shoes4' in name)
    ground = np.array([0, sole, 0])
    parts = []
    for mesh, wanted in [
        (base, [1, 3, 4, 6, 8, 12, 13, 14, 15, 20]),
        (clothes, [*range(24), 25, 26, 28, 29, 30, 31, 32, 33, 34]),
    ]:
        for i in wanted:
            name, _, tri = mesh.sections[i]
            if name == 'cf_m_body':
                # Bake this outfit's body visibility into the exported topology.
                mask = np.asarray(Image.open(directory / 'cf_m_body_AM_04.png'))[:, :, 0]
                xyz = mesh.vertices[:, :3]
                uv = (mesh.vertices[:, 6:] * (np.array(mask.shape[::-1])-1)).round().astype(int)
                visible = mask[uv[:, 1].clip(0, 511), uv[:, 0].clip(0, 511)] >= 128
                # Only keep exposed lower legs, hands and neck on this coordinate.
                exposed = (((xyz[:, 1] < .80) & (xyz[:, 1] > .115)) |
                           (abs(xyz[:, 0]) > .49) | ((abs(xyz[:, 0]) < .09) & (xyz[:, 1] > 1.27)))
                tri = tri[(exposed & visible)[tri].any(1)]
            ids, indices = np.unique(tri[:, ::-1].ravel(), return_inverse=True)
            parts.append((mesh, name, ids, indices))
    used = {0}
    for mesh, _, ids, _ in parts:
        used.update(mesh.joints[ids][mesh.weights[ids] > 0].tolist())
    for i, (name, _, _) in enumerate(base.bones):
        if name.startswith(('cf_j_sk_', 'cf_j_hand_', 'cf_j_foot_', 'cf_j_head')):
            used.add(i)
    for i in list(used):
        while i:
            i = base.bones[i][2]
            if i in used:
                break
            used.add(i)
    ids = sorted(used)
    lookup = np.zeros(len(base.bones), 'i')
    lookup[ids] = np.arange(len(ids))
    nodes = model.doc['nodes']
    inverse = np.tile(np.eye(4), (len(ids), 1, 1))
    for k, i in enumerate(ids):
        name, p, parent = base.bones[i]
        if 345 <= i <= 350:
            name = 'ElainaRight' + str(i - 345)
        if 578 <= i <= 584:
            name = 'ElainaLeft' + str(i - 578)
        translation = p * basis - ground
        inverse[k, 3, :3] = -translation
        if i:
            translation = (p - base.bones[parent][1]) * basis
            nodes[lookup[parent]].setdefault('children', []).append(k)
        nodes.append(dict(name=name, translation=translation.tolist()))
    model.doc['skins'].append(dict(joints=list(range(len(ids))), skeleton=0,
                                   inverseBindMatrices=model.attribute(inverse.reshape(-1, 16))))

    blink = np.zeros_like(base.vertices[:, :3])
    focus = np.zeros_like(blink)
    if studio:
        for key in ('mayuge.mayu00_sinken_op', 'kuti_face.f00_sinken03_cl'):
            shape = base.morphs[key]
            focus[shape['id']] = shape['d'] * basis
    for key, shape in base.morphs.items():
        if (key.startswith(('eye_face.', 'eye_nose.', 'eye_siro', 'eye_line_')) or
                (studio and key.startswith('mayuge.'))) and key.endswith('_def_cl'):
            opened = base.morphs[key[:-2] + 'op']
            assert np.array_equal(opened['id'], shape['id'])
            blink[shape['id']] = (shape['d'] - opened['d']) * basis
    face = ['cf_m_face_00_DM', 'cf_m_hitomi_00_cf_Ohitomi_L02_ot1', 'cf_m_hitomi_00_cf_Ohitomi_L02_ot2']
    layers = [model.texture(directory / (name + '.png'), 1024 if studio else 512)[0] for name in face]
    surface = studio_layers(directory, model, layers) if studio else None
    eyes_xyz = []
    for section in (14, 15):
        xyz = base.vertices[np.unique(base.sections[section][2]), :3]
        eyes_xyz.append((xyz.min(0) + xyz.max(0)) * .5)
    eye_center = np.mean(eyes_xyz, 0)
    count = 0
    for k, (mesh, material, subset, indices) in enumerate(parts):
        name = 'Elaina__' + material.replace(' ', '_')
        if k in (6, 8):
            name += '_B'
        source = mesh.directory / 'pre_light' / (material + '_light.png')
        if studio and material.startswith(('cf_m_hitomi', 'cf_m_eyeline', 'cf_m_mayuge', 'cf_m_noseline')):
            source = mesh.directory / (material + '_MT_CT.png')
        tex, masked = model.texture(source, 1024 if material.startswith(
            ('cf_m_face', 'cf_m_body', 'cf_m_top', 'cf_m_bot')) else 512)
        pbr = dict(baseColorTexture=dict(index=tex), metallicFactor=0, roughnessFactor=1)
        model.doc['materials'].append(dict(name=name, doubleSided=True,
                                           alphaMode='BLEND' if masked else 'OPAQUE', pbrMetallicRoughness=pbr))
        vertices = mesh.vertices[subset]
        layer = surface(mesh.directory, material) if studio else {}
        if layer:
            model.doc['materials'][-1]['extras'] = dict(kksSurface=layer)
        attrs = dict(POSITION=model.attribute(vertices[:, :3] * basis - ground, bounds=True),
                     NORMAL=model.attribute(vertices[:, 3:6] * basis),
                     TEXCOORD_0=model.attribute(vertices[:, 6:]),
                     JOINTS_0=model.attribute(lookup[mesh.joints[subset]], 'H'),
                     WEIGHTS_0=model.attribute(mesh.weights[subset]))
        if 'hair' in layer:
            # Continuous crown coordinates in the measured bind frame.
            x, y, z = ((vertices[:, :3] - eye_center) * basis).T
            u = np.arctan2(x, np.maximum(.001, z + .103)) / (2 * np.pi)
            attrs['TEXCOORD_1'] = model.attribute(np.column_stack((u, y)))
        primitive = dict(attributes=attrs, indices=model.attribute(indices, 'H'), material=k)
        spec = dict(name=name, primitives=[primitive])
        if mesh is base:
            for key, delta in [('Blink', blink), ('Focus', focus)]:
                if not delta[subset].any():
                    continue
                primitive.setdefault('targets', []).append(dict(POSITION=model.attribute(delta[subset], bounds=True)))
                spec.setdefault('weights', []).append(0)
                spec.setdefault('extras', {}).setdefault('targetNames', []).append(key)
        model.doc['meshes'].append(spec)
        model.doc['scenes'][0]['nodes'].append(len(nodes))
        nodes.append(dict(name=name, mesh=k, skin=0))
        count += len(indices) // 3
    eyes = {key: info[key] for key in ('pupilOffset', 'pupilScale', 'highlightUpOffset', 'highlightDownOffset',
                                       'eyeRotation', 'highlightUpColor', 'highlightDownColor')}
    model.doc['scenes'][0]['extras'] = dict(kksCharacter='elaina', kksLayers=layers, kksEyes=eyes)
    model.write(output)
    print(len(ids), 'joints,', len(parts), 'meshes,', count, 'triangles,', len(layers), 'layers,',
          output.stat().st_size, 'bytes')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('directory', type=Path)
    cli.add_argument('output', type=Path)
    cli.add_argument('--basic', action='store_true', help='Omit supplemental Studio materials and expressions')
    args = cli.parse_args()
    if args.output.suffix != '.glb' or args.output.exists():
        cli.error('Please supply an unused .glb output path')
    convert(args.directory, args.output, not args.basic)
