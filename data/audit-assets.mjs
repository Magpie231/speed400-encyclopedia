#!/usr/bin/env node
// Audits compiled .glb files against the PART_* IDs in data/parts_catalog.json.
//
//   npm run audit-assets            # public/assets/models/
//   node data/audit-assets.mjs DIR  # any other folder
//
// For every .glb it reads the glTF JSON chunk and checks that
//   - each node named PART_* is an exact catalog ID (catches typos and Blender ".001" suffixes);
//   - no ID appears twice, in one file or across the sub-assembly files;
//   - each PART_* node has geometry at or below it (only nodes in the default scene count,
//     because that is all the viewer renders);
//   - the files the viewer loads hold what it expects: speed400_master.glb every part,
//     <subsystem>.glb exactly the parts of that sub-assembly.
// Un-pulled Git LFS pointers are reported and skipped. No .glb at all is not a failure:
// the viewer runs on the dev proxy until assets arrive. Exits 1 on any error.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const dir = resolve(process.argv[2] ?? here('../public/assets/models'));
const catalog = JSON.parse(readFileSync(here('./parts_catalog.json'), 'utf8'));
const subsystemOf = new Map(catalog.parts.map((part) => [part.id, part.subsystem]));
const subsystems = [...new Set(subsystemOf.values())];
const MASTER = 'speed400_master.glb';

const errors = [];
const warnings = [];

function walk(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(folder, entry.name)) : entry.name.toLowerCase().endsWith('.glb') ? [join(folder, entry.name)] : [],
  );
}

/** Returns the glTF JSON of a .glb, or a string saying why it could not be read. */
function readGlb(file) {
  const buffer = readFileSync(file);
  if (buffer.subarray(0, 40).toString('latin1').startsWith('version https://git-lfs')) return 'lfs';
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== 0x46546c67) return 'not a binary glTF (bad magic)';
  if (buffer.readUInt32LE(4) !== 2) return `glTF container version ${buffer.readUInt32LE(4)}, expected 2`;
  const length = buffer.readUInt32LE(12);
  if (buffer.readUInt32LE(16) !== 0x4e4f534a || 20 + length > buffer.length) return 'first chunk is not a complete JSON chunk';
  try {
    return JSON.parse(buffer.subarray(20, 20 + length).toString('utf8'));
  } catch (error) {
    return `JSON chunk does not parse: ${error.message}`;
  }
}

function hasGeometry(nodes, index, seen = new Set()) {
  if (seen.has(index) || !nodes[index]) return false;
  seen.add(index);
  return nodes[index].mesh !== undefined || (nodes[index].children ?? []).some((child) => hasGeometry(nodes, child, seen));
}

const files = walk(dir).sort();
const partsIn = new Map(); // file name -> Set of catalog IDs found in it
for (const file of files) {
  const name = relative(dir, file);
  const gltf = readGlb(file);
  if (gltf === 'lfs') {
    warnings.push(`${name}: Git LFS pointer, not the model itself; run "git lfs pull" and audit again`);
    continue;
  }
  if (typeof gltf === 'string') {
    errors.push(`${name}: ${gltf}`);
    continue;
  }
  const nodes = gltf.nodes ?? [];
  // The viewer renders only the default scene, so only nodes reachable from it count.
  const reachable = new Set();
  const visit = (index) => {
    if (reachable.has(index) || !nodes[index]) return;
    reachable.add(index);
    (nodes[index].children ?? []).forEach(visit);
  };
  (gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? []).forEach(visit);
  const found = new Set();
  nodes.forEach((node, index) => {
    const id = typeof node.name === 'string' ? node.name : '';
    if (!id.startsWith('PART_')) return;
    if (!reachable.has(index)) {
      warnings.push(`${name}: ${id} is outside the default scene, so the viewer never loads it`);
      return;
    }
    if (!subsystemOf.has(id)) {
      const base = id.replace(/[._-]\d+$/, '');
      errors.push(`${name}: node "${id}" is not a catalog ID${subsystemOf.has(base) ? ` (did you mean ${base}? rename the node, suffixes are not matched)` : ''}`);
      return;
    }
    if (found.has(id)) errors.push(`${name}: ${id} appears on more than one node`);
    found.add(id);
    if (!hasGeometry(nodes, index)) errors.push(`${name}: ${id} has no mesh at or below it`);
  });
  partsIn.set(name, found);

  const expected =
    name === MASTER ? [...subsystemOf.keys()] : subsystems.includes(name.replace(/\.glb$/, '')) ? [...subsystemOf].filter(([, s]) => `${s}.glb` === name).map(([id]) => id) : null;
  if (!expected) {
    warnings.push(`${name}: ${found.size} PART_* node(s); the viewer only loads ${MASTER} and <subsystem>.glb, so this file is not used`);
    continue;
  }
  for (const id of expected) if (!found.has(id)) errors.push(`${name}: missing ${id}`);
  for (const id of found) if (!expected.includes(id)) errors.push(`${name}: ${id} belongs in ${subsystemOf.get(id)}.glb`);
  console.log(`${name}: ${expected.filter((id) => found.has(id)).length}/${expected.length} expected parts, ${nodes.length} nodes${gltf.extensionsRequired?.length ? `, requires ${gltf.extensionsRequired.join(', ')}` : ''}`);
}

// What the viewer would actually show: the master if present, otherwise the sub-assembly files.
const loaded = partsIn.has(MASTER) ? [MASTER] : subsystems.map((s) => `${s}.glb`).filter((name) => partsIn.has(name));
const covered = new Set(loaded.flatMap((name) => [...partsIn.get(name)]));
const onProxy = [...subsystemOf.keys()].filter((id) => !covered.has(id));

for (const warning of warnings) console.warn(`warning: ${warning}`);
if (errors.length) {
  console.error(`audit-assets: ${errors.length} problem(s) in ${dir}`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(
  files.length === 0
    ? `audit-assets: no .glb files in ${dir}; nothing to audit (all ${subsystemOf.size} parts use the dev proxy)`
    : `audit-assets OK: ${files.length} file(s), ${covered.size}/${subsystemOf.size} catalog parts have compiled geometry` +
        (onProxy.length ? `; still on the dev proxy: ${onProxy.join(', ')}` : ''),
);
