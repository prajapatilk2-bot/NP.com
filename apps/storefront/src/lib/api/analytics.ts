import { track, type TrackedEventType, type TrackProps } from "@/lib/analytics";

/** Fire-and-forget; catches everything internally. Never await this. */
export const trackEvent = (event: { eventType: TrackedEventType } & TrackProps): void => {
  const { eventType, ...props } = event;
  track(eventType, props);
};
