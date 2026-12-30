const PRESS_WAIT_MS = 500;

export function createPressGuard() {
  let countsFrom = 0;
  return {
    restart: () => {
      countsFrom = performance.now() + PRESS_WAIT_MS;
    },
    counts: ({ timeStamp }) => timeStamp >= countsFrom,
  };
}
