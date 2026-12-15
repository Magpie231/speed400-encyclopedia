#!/usr/bin/env node
// Validates data/parts_catalog.json:
//   1. against data/parts_catalog.schema.json (JSON Schema draft 2020-12);
//   2. 1-to-1 against the PART_* registry in CONTRACT.md Section 4, including
//      which sub-assembly each ID is listed under;
//   3. every interacts_with edge points at a real, different part;
//   4. the dev proxy (src/app/DevProxyBike.tsx) has a volume for every part.
// Run with: npm run validate:data
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const errors = [];

const schema = JSON.parse(read('./parts_catalog.schema.json'));
const catalog = JSON.parse(read('./parts_catalog.json'));

// 1. schema
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);
if (!validate(catalog)) {
  for (const e of validate.errors ?? []) errors.push(`schema: ${e.instancePath || '/'} ${e.message}`);
}

const parts = Array.isArray(catalog.parts) ? catalog.parts : [];
const ids = parts.map((part) => part.id);
const idSet = new Set(ids);
for (const id of idSet) {
  if (ids.filter((other) => other === id).length > 1) errors.push(`duplicate id: ${id}`);
}

// 2. CONTRACT.md Section 4 registry
const contract = read('../CONTRACT.md');
const section = contract.slice(contract.indexOf('## 4.'), contract.indexOf('## 5.'));
const registry = new Map();
let subsystem = null;
for (const line of section.split('\n')) {
  const heading = /^###\s+`([^`]+)`/.exec(line);
  if (heading) subsystem = heading[1];
  const entry = /^-\s+`(PART_[A-Z0-9_]+)`/.exec(line);
  if (entry) registry.set(entry[1], subsystem);
}
if (registry.size === 0) errors.push('could not read the PART_* registry from CONTRACT.md Section 4');
for (const [id, expected] of registry) {
  const part = parts.find((candidate) => candidate.id === id);
  if (!part) errors.push(`missing from catalog: ${id}`);
  else if (part.subsystem !== expected) errors.push(`${id}: subsystem ${part.subsystem}, CONTRACT.md says ${expected}`);
}
for (const id of idSet) if (!registry.has(id)) errors.push(`not in CONTRACT.md Section 4: ${id}`);

// 3. interaction graph
let edges = 0;
for (const part of parts) {
  for (const edge of part.interacts_with ?? []) {
    edges += 1;
    if (!idSet.has(edge.target_id)) errors.push(`${part.id}: interacts_with unknown part ${edge.target_id}`);
    if (edge.target_id === part.id) errors.push(`${part.id}: interacts_with itself`);
  }
}

// 4. dev proxy coverage
const proxy = read('../src/app/DevProxyBike.tsx');
const proxyIds = new Set([...proxy.matchAll(/^\s{2}(PART_[A-Z0-9_]+):/gm)].map((match) => match[1]));
for (const id of idSet) if (!proxyIds.has(id)) errors.push(`no dev proxy volume: ${id}`);
for (const id of proxyIds) if (!idSet.has(id)) errors.push(`dev proxy volume for unknown part: ${id}`);

if (errors.length) {
  console.error(`parts_catalog.json: ${errors.length} problem(s)`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

const verified = parts.filter((part) => part.oem_part_number !== 'TBD').length;
console.log(
  `parts_catalog.json OK: schema valid, ${parts.length}/${registry.size} CONTRACT.md parts, ` +
    `${edges} interaction edges, ${proxyIds.size} proxy volumes, ` +
    `${verified} OEM numbers verified, ${parts.length - verified} TBD`,
);
