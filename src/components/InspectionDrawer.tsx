import { EngineSoundButtons } from './AudioControls';
import { useEffect, useRef, useState } from 'react';
import { SUBSYSTEM_LABEL, getPart, type Part } from '../store/catalog';
import { useShowroom } from '../store/useShowroom';

const AUD = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });

function isVerified(oem: string): boolean {
  return oem.trim() !== '' && oem.trim().toUpperCase() !== 'TBD';
}

/** Parts whose drawer offers the engine sounds. */
const ENGINE_SOUND_PARTS: ReadonlySet<string> = new Set(['PART_EXHAUST_SILENCER', 'PART_ENGINE_TR400_BLOCK']);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

function OemNumber({ part }: { part: Part }) {
  const [copied, setCopied] = useState(false);
  const verified = isVerified(part.oem_part_number);

  useEffect(() => setCopied(false), [part.id]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(part.oem_part_number);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div>
      <p className="eyebrow">OEM part number</p>
      <div className={verified ? 'oem' : 'oem oem--tbd'}>
        <code>{verified ? part.oem_part_number : 'TBD'}</code>
        {verified && (
          <button type="button" className="copy" onClick={copy} aria-label="Copy OEM part number">
            {copied ? 'Copied' : 'Copy'}
          </button>
        )}
      </div>
      {!verified && <p className="fine">Not verified on a public fiche</p>}
    </div>
  );
}

function Price({ part }: { part: Part }) {
  const price = part.estimated_price_aud;
  const ukList = part.specs['UK list price'];
  return (
    <div>
      <p className="eyebrow">Est. price (AUD)</p>
      {price === null ? (
        <p className="price price--none">Not verified</p>
      ) : (
        <p className="price">≈ {AUD.format(price)}</p>
      )}
      {price === null && ukList && <p className="fine">UK list {ukList}</p>}
      {price !== null && part.specs['Price basis'] && <p className="fine">{part.specs['Price basis']}</p>}
      {(part.price_source_url || part.price_checked_date) && (
        <p className="fine">
          {part.price_source_url && (
            <a href={part.price_source_url} target="_blank" rel="noreferrer noopener">
              {hostOf(part.price_source_url)}
            </a>
          )}
          {part.price_source_url && part.price_checked_date && ' · '}
          {part.price_checked_date && `checked ${part.price_checked_date}`}
        </p>
      )}
    </div>
  );
}

/** Right-hand drawer: everything the catalog knows about the selected part. */
export function InspectionDrawer() {
  const selectedId = useShowroom((state) => state.selectedId);
  const select = useShowroom((state) => state.select);
  const hover = useShowroom((state) => state.hover);
  const body = useRef<HTMLDivElement>(null);
  const part = getPart(selectedId);

  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [selectedId]);

  if (!part) return null;
  const specs = Object.entries(part.specs);
  const service = part.service_notes;

  return (
    <aside className="drawer glass" aria-label={`${part.display_name} details`} key={part.id}>
      <header className="drawer__head">
        <span className="badge">{SUBSYSTEM_LABEL[part.subsystem]}</span>
        <h2>{part.display_name}</h2>
        <p className="drawer__id">{part.id}</p>
        <button type="button" className="drawer__close" onClick={() => select(null)} aria-label="Close inspection panel">
          ×
        </button>
      </header>

      <div className="drawer__body" ref={body}>
        <section className="field field__pair">
          <OemNumber part={part} />
          <Price part={part} />
        </section>

        <section className="field">
          <h3 className="eyebrow">Primary function</h3>
          <p>{part.primary_function}</p>
        </section>

        {specs.length > 0 && (
          <section className="field">
            <h3 className="eyebrow">Key specs</h3>
            <dl className="specs">
              {specs.map(([label, value]) => (
                <div key={label} style={{ display: 'contents' }}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {ENGINE_SOUND_PARTS.has(part.id) && (
          <section className="field">
            <h3 className="eyebrow">Exhaust note</h3>
            <EngineSoundButtons />
            <p className="fine">Synthesised from the engine's firing rate and silencer resonances, not a recording of the bike.</p>
          </section>
        )}

        {service && (
          <section className="field">
            <h3 className="eyebrow">
              Service &amp; wear
              {service.wear_item && <span className="wear">Wear item</span>}
            </h3>
            <dl className="service">
              {service.interval && (
                <>
                  <dt>Interval</dt>
                  <dd>{service.interval}</dd>
                </>
              )}
              {service.spec && (
                <>
                  <dt>Spec</dt>
                  <dd>{service.spec}</dd>
                </>
              )}
              {service.notes && (
                <>
                  <dt>Notes</dt>
                  <dd>{service.notes}</dd>
                </>
              )}
            </dl>
            {service.source_url && (
              <p className="fine">
                <a href={service.source_url} target="_blank" rel="noreferrer noopener">
                  {service.source ?? hostOf(service.source_url)}
                </a>
                {service.checked_date && ` · read ${service.checked_date}`}. Check your own handbook before working on the bike.
              </p>
            )}
          </section>
        )}

        {part.interacts_with.length > 0 && (
          <section className="field">
            <h3 className="eyebrow">Interacts with</h3>
            <ul className="links">
              {part.interacts_with.map((edge) => {
                const target = getPart(edge.target_id);
                if (!target) return null;
                return (
                  <li key={edge.target_id}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        hover(null);
                        select(target.id);
                      }}
                      onMouseEnter={() => hover(target.id)}
                      onMouseLeave={() => hover(null)}
                      onFocus={() => hover(target.id)}
                      onBlur={() => hover(null)}
                    >
                      <span className="chip__name">
                        {target.display_name}
                        <span className="chip__rel">{edge.relationship}</span>
                      </span>
                      <span className="chip__why">{edge.explanation}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
