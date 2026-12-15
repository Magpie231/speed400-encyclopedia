"""Stage 5. Preserve pick targets while staging the outer hardware first."""
from pathlib import Path
import json
import os
from placement import world_location
import struct
import numpy as np

root = Path(__file__).resolve().parents[1]
D = root/'pipeline/dist'
module = os.getenv('ACTIVE_MODULE','01_chassis_frame')
assert module in ('01_chassis_frame','02_powertrain_tr400','03_front_end_steering', '04_wheels_brakes_rear', '05_bodywork_ergonomics')
if module != '01_chassis_frame':
    D /= module
file = root/'public/assets/models'/(module+'.glb')
data = file.read_bytes()
doc = json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
rig = {}
for node in doc['nodes']:
    name = node['name']
    pos = np.fromfile(D/(name+'.POSITION'),'<f4').reshape(-1,3)+world_location(doc,node)
    if module=='04_wheels_brakes_rear' and 'CALIPER' not in name:
        # Moving links, rings and spring retain their mechanical constraints.
        rig[name] = dict(vertices=len(pos),release=[])
        continue
    triangles = np.fromfile(D/(name+'.indices'),'<u4').reshape(-1,3)
    # Reconnect UV and normal splits for component detection only.
    _,labels = np.unique(pos,axis=0,return_inverse=True)
    labels = labels.ravel()
    parent = list(range(len(_)))
    def find(a):
        while a != parent[a]:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a,b,c in labels[triangles].tolist():
        parent[find(b)] = parent[find(c)] = find(a)
    ids = np.array([find(i) for i in labels])
    releases = []
    for key in np.unique(ids):
        indices = np.flatnonzero(ids==key)
        p = pos[indices]
        size = np.ptp(p,axis=0)
        center = (p.max(0)+p.min(0))/2
        # Short outboard revolved fasteners, including socket heads and washers.
        if (abs(center[0])>.028 and .007 < size[1] < .035 and
            abs(size[1]-size[2])<.001 and size[0]<.012 and len(p)>95):
            for run in np.split(indices,np.where(np.diff(indices)>1)[0]+1):
                releases.append([int(run[0]),int(run[-1]+1),int(np.sign(center[0]))])
    assert releases or module in ('03_front_end_steering','04_wheels_brakes_rear', '05_bodywork_ergonomics')
    print(name,len(releases),'release ranges')
    rig[name] = dict(vertices=len(pos),release=releases)
file.with_suffix('.rig.json').write_text(json.dumps(rig,separators=(',',':'))+'\n')
