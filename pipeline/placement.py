"""The audit enforces a single parent level, identity rotation and unit scale."""

import numpy as np


def world_location(doc, node):
    origin = np.array(node['translation'], dtype=float)
    parent = node['extras'].get('parentPart')
    if parent:
        origin += next(n['translation'] for n in doc['nodes'] if n['name'] == parent)
    return origin
