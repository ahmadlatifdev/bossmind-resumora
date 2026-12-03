import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { loadResumeDraft } from './userAccess';

export type JourneyState =
  'NOT_LOGGED_IN' | 'NO_PLAN' | 'READY_TO_UPLOAD' | 'PARSING' | 'REVIEWING_DRAFT' | 'COMPLETED';

export interface NextAction {
  label: string;
  route: string;
}

/**
 * State-driven user journey engine. Derives the user's funnel position from
 * Firebase Auth + subscription + the saved resume draft, and exposes the exact
 * next action to route them to.
 */
export function useUserJourney() {
  const { user, loading, subscriptionActive } = useAuth();
  const draft = loadResumeDraft();

  return useMemo(() => {
    let state: JourneyState;
    if (loading) {
      state = 'NOT_LOGGED_IN';
    } else if (!user) {
      state = 'NOT_LOGGED_IN';
    } else if (!subscriptionActive) {
      state = 'NO_PLAN';
    } else if (draft && draft.completed) {
      state = 'COMPLETED';
    } else if (draft && (draft.name || draft.summary)) {
      state = 'REVIEWING_DRAFT';
    } else {
      state = 'READY_TO_UPLOAD';
    }

    const nextAction: NextAction =
      state === 'NOT_LOGGED_IN'
        ? { label: 'Sign in', route: '/login' }
        : state === 'NO_PLAN'
          ? { label: 'Choose a plan', route: '/pricing' }
          : state === 'REVIEWING_DRAFT'
            ? { label: 'Review & Generate PDF', route: '/resume-studio' }
            : state === 'COMPLETED'
              ? { label: 'View account', route: '/account' }
              : { label: 'Upload Resume', route: '/resume-studio' };

    return { state, nextAction, loading, subscriptionActive, user };
  }, [user, subscriptionActive, draft, loading]);
}
