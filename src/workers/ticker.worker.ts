/** A steady clock that keeps running when the page's own timers are throttled. */
let id: ReturnType<typeof setInterval> | undefined;
onmessage = (e: MessageEvent<number>) => {
  clearInterval(id);
  if (e.data > 0) id = setInterval(() => postMessage(0), e.data);
};
