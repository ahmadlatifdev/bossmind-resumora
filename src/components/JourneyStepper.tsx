import React from 'react';

export type StepperStep = 'upload' | 'review' | 'download';

const STEPS: Array<{ id: StepperStep; label: string }> = [
  { id: 'upload', label: 'Upload' },
  { id: 'review', label: 'Review AI Draft' },
  { id: 'download', label: 'Download Final PDF' },
];

/**
 * Contextual progress stepper shown at the top of the Resume Studio.
 * Highlights the active step and greys out future steps.
 */
export default function JourneyStepper({ activeStep }: { activeStep: StepperStep }) {
  const activeIndex = STEPS.findIndex((s) => s.id === activeStep);
  return (
    <ol className="journey-stepper" aria-label="Resume progress">
      {STEPS.map((step, i) => {
        const isDone = i < activeIndex;
        const isActive = i === activeIndex;
        return (
          <li
            key={step.id}
            className="journey-stepper__step"
            data-active={isActive || undefined}
            data-done={isDone || undefined}
            aria-current={isActive ? 'step' : undefined}
          >
            <span className="journey-stepper__num">{isDone ? '✓' : i + 1}</span>
            <span className="journey-stepper__label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
