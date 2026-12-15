import raw from '../../data/parts_catalog.json';

/** Sub-assembly keys, exactly as enumerated in data/parts_catalog.schema.json. */
export const SUBSYSTEMS = [
  '01_chassis_frame',
  '02_powertrain_tr400',
  '03_front_end_steering',
  '04_wheels_brakes_rear',
  '05_bodywork_ergonomics',
] as const;

export type Subsystem = (typeof SUBSYSTEMS)[number];

export const SUBSYSTEM_LABEL: Record<Subsystem, string> = {
  '01_chassis_frame': 'Chassis',
  '02_powertrain_tr400': 'Powertrain',
  '03_front_end_steering': 'Front End',
  '04_wheels_brakes_rear': 'Wheels & Brakes',
  '05_bodywork_ergonomics': 'Bodywork',
};

export interface PartInteraction {
  target_id: string;
  relationship: string;
  explanation: string;
}

export interface ServiceNotes {
  interval?: string;
  spec?: string;
  /** True if the part, or a consumable it carries, wears out in normal use. */
  wear_item: boolean;
  notes?: string;
  /** Document and pages the figures were read from. */
  source?: string;
  source_url?: string;
  checked_date?: string;
}

export interface Part {
  id: string;
  display_name: string;
  subsystem: Subsystem;
  oem_part_number: string;
  estimated_price_aud: number | null;
  price_source_url?: string | null;
  price_checked_date?: string | null;
  primary_function: string;
  specs: Record<string, string>;
  explode_vector: [number, number, number];
  interacts_with: PartInteraction[];
  service_notes?: ServiceNotes;
}

interface Catalog {
  vehicle: string;
  schema_version: string;
  parts: Part[];
}

const catalog = raw as unknown as Catalog;

export const PARTS: readonly Part[] = catalog.parts;
export const CATALOG_VERSION = catalog.schema_version;

const byId = new Map<string, Part>(PARTS.map((part) => [part.id, part]));

export function getPart(id: string | null | undefined): Part | undefined {
  return id ? byId.get(id) : undefined;
}

export function isPartId(id: string): boolean {
  return byId.has(id);
}

const NO_RELATED: ReadonlySet<string> = new Set();

/** One undirected link per pair of parts that interact (in either direction). */
export interface PartLink {
  a: string;
  b: string;
}

const linkKeys = new Set<string>();
export const LINKS: readonly PartLink[] = PARTS.flatMap((part) =>
  part.interacts_with.flatMap((edge) => {
    const [a, b] = part.id < edge.target_id ? [part.id, edge.target_id] : [edge.target_id, part.id];
    const key = `${a}|${b}`;
    if (!byId.has(edge.target_id) || linkKeys.has(key)) return [];
    linkKeys.add(key);
    return [{ a, b }];
  }),
);

const neighbours = new Map<string, Set<string>>(PARTS.map((part) => [part.id, new Set<string>()]));
for (const { a, b } of LINKS) {
  neighbours.get(a)!.add(b);
  neighbours.get(b)!.add(a);
}

/** Parts linked to `id` in either direction. */
export function linkedIdsOf(id: string | null): ReadonlySet<string> {
  return (id && neighbours.get(id)) || NO_RELATED;
}

const relatedCache = new Map<string, ReadonlySet<string>>();

/** IDs a part declares in `interacts_with` (only ones that exist in the catalog). */
export function relatedIdsOf(id: string | null): ReadonlySet<string> {
  if (!id) return NO_RELATED;
  let set = relatedCache.get(id);
  if (!set) {
    set = new Set(
      (byId.get(id)?.interacts_with ?? []).map((edge) => edge.target_id).filter((t) => byId.has(t)),
    );
    relatedCache.set(id, set);
  }
  return set;
}

export function searchParts(query: string, limit = 8): Part[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  return PARTS.filter((part) => {
    const haystack = `${part.display_name} ${part.id} ${part.oem_part_number} ${
      SUBSYSTEM_LABEL[part.subsystem]
    }`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  }).slice(0, limit);
}
