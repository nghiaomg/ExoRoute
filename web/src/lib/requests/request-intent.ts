let failuresRequested = false;

export function requestFailuresView(): void {
  failuresRequested = true;
}

export function takeRequestedStatus(): 'failure' | 'all' {
  const status = failuresRequested ? 'failure' : 'all';
  failuresRequested = false;
  return status;
}
