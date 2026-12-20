/** What tabs tell each other. Anything else that arrives is ignored. */
export type Message =
  { type: 'boards' } | { type: 'saved'; boardId: string } | { type: 'release'; boardId: string };

export interface Channel {
  post(message: Message): void;
  close(): void;
}

const isMessage = (value: unknown): value is Message => {
  const { type, boardId } = (value ?? {}) as Record<string, unknown>;
  if (type === 'boards') return true;
  return (type === 'saved' || type === 'release') && typeof boardId === 'string';
};

export function openChannel(name: string, receive: (message: Message) => void): Channel {
  if (typeof BroadcastChannel !== 'function') return { post: () => undefined, close: () => undefined };
  const channel = new BroadcastChannel(name);
  channel.onmessage = (event: MessageEvent) => {
    if (isMessage(event.data)) receive(event.data);
  };
  return {
    post: (message) => channel.postMessage(message),
    close: () => channel.close(),
  };
}
