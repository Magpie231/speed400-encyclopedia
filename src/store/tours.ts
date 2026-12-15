import raw from '../../data/tours.json';

export interface TourStep {
  part_id: string;
  headline: string;
  callout: string;
  /** True when the step starts a new chain instead of following an interaction edge. */
  new_chain?: boolean;
}

export interface Tour {
  id: string;
  title: string;
  summary: string;
  steps: TourStep[];
}

/** Curated walks through the part graph. Authored in data/tours.json, checked by data/validate.mjs. */
export const TOURS: readonly Tour[] = (raw as { tours: Tour[] }).tours;

export function getTour(id: string | null | undefined): Tour | undefined {
  return id ? TOURS.find((tour) => tour.id === id) : undefined;
}
