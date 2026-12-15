"""Check decoded triangle normals across glTF UV and normal splits."""
from pathlib import Path
import sys
import os
import numpy as np

D = Path(__file__).resolve().parent/'dist'
if os.getenv('ACTIVE_MODULE') in ('02_powertrain_tr400', '03_front_end_steering', '04_wheels_brakes_rear', '05_bodywork_ergonomics'):
    D /= os.environ['ACTIVE_MODULE']


def check(name):
    vertices = np.fromfile(D/(name+'.POSITION'), '<f4').reshape(-1, 3).astype(float)
    faces = np.fromfile(D/(name+'.indices'), '<u4').reshape(-1, 3)
    xyz = vertices[faces]
    normals = np.cross(xyz[:, 1]-xyz[:, 0], xyz[:, 2]-xyz[:, 0])
    double_area = np.linalg.norm(normals, axis=1)
    assert np.all(double_area > 0), f'{name} has degenerate triangles'
    normals /= double_area[:, None]

    # Match positions across attribute seams. Separate capped shells can
    # share an internal edge (e.g. the two stays inside the latch saddle).
    _, ids = np.unique(vertices, axis=0, return_inverse=True)
    corners = ids.ravel()[faces]
    pairs = np.stack([corners, np.roll(corners, 1, axis=1)], axis=-1).reshape(-1, 2)
    _, group, count = np.unique(np.sort(pairs, axis=1), axis=0,
                                return_inverse=True, return_counts=True)
    assert np.all(count % 2 == 0), f'{name} has unmatched edges'
    order = np.argsort(group.ravel())//3
    start = np.cumsum(count)-count
    right_angles = 0
    for n in np.unique(count):
        offsets = start[count == n]
        for i in range(n):
            a = order[offsets+i]
            for j in range(i+1, n):
                b = order[offsets+j]
                cosine = np.einsum('ij,ij->i', normals[a], normals[b])
                right_angles += np.count_nonzero(np.abs(cosine) < np.sin(np.radians(.5)))
    print(name, len(faces), 'triangles,', right_angles, 'right angles')
    assert right_angles == 0


if __name__ == '__main__':
    assert len(sys.argv) in (4,8,15,16)
    for part in sys.argv[1:]:
        check(part)
