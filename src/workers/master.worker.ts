import { MasterJobs, type Order } from '../audio/master/jobs';

declare function postMessage(message: unknown, transfer?: Transferable[]): void;

const channel = new MessageChannel();
let next: (() => void) | null = null;
channel.port1.onmessage = () => next?.();

const jobs = new MasterJobs(
  (answer, transfer) => postMessage(answer, transfer ?? []),
  () =>
    new Promise((ok) => {
      next = ok;
      channel.port2.postMessage(0);
    }),
);
onmessage = (e: MessageEvent<Order>) => jobs.take(e.data);
