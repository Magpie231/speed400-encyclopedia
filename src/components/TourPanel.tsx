import { getPart } from '../store/catalog';
import { TOURS, getTour } from '../store/tours';
import { useShowroom } from '../store/useShowroom';

/** Tour launcher, or the current step's engineering callout while a tour runs. */
export function TourPanel() {
  const active = useShowroom((state) => state.tour);
  const startTour = useShowroom((state) => state.startTour);
  const stepTour = useShowroom((state) => state.stepTour);
  const endTour = useShowroom((state) => state.endTour);

  const tour = getTour(active?.id);
  if (!active || !tour) {
    return (
      <div className="toolbar__group">
        <p className="eyebrow">Guided tours</p>
        <div className="tour-list">
          {TOURS.map(({ id, title, summary, steps }) => (
            <button key={id} type="button" className="tour-start" title={summary} onClick={() => startTour(id)}>
              {title}
              <span>{steps.length} stops</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const step = tour.steps[active.step];
  const last = active.step === tour.steps.length - 1;
  return (
    <section className="tour" aria-label={`Guided tour: ${tour.title}`}>
      <div className="tour__head">
        <p className="eyebrow">{tour.title}</p>
        <span className="tour__count">
          {active.step + 1} / {tour.steps.length}
        </span>
      </div>
      <div className="tour__progress" aria-hidden="true">
        {tour.steps.map((_, index) => (
          <i key={index} className={index <= active.step ? 'on' : undefined} />
        ))}
      </div>
      <div aria-live="polite">
        <h3 className="tour__headline">{step.headline}</h3>
        <p className="tour__part">{getPart(step.part_id)?.display_name}</p>
        <p className="tour__callout">{step.callout}</p>
      </div>
      <div className="tour__nav">
        <button type="button" className="btn" disabled={active.step === 0} onClick={() => stepTour(-1)}>
          Back
        </button>
        {last ? (
          <button type="button" className="btn btn--primary" onClick={endTour}>
            Finish
          </button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => stepTour(1)}>
            Next
          </button>
        )}
        <button type="button" className="link-btn" onClick={endTour}>
          End tour
        </button>
      </div>
    </section>
  );
}
