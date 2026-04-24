// Typed message bus between service worker, side panel, and content scripts.
//
// Chrome's `chrome.runtime.sendMessage` and `onMessage` are untyped — a
// stringly-typed blob everyone has to remember. This thin wrapper lets
// each extension declare its message registry once (a type with a tag
// discriminator) and get full type safety on both ends.
//
// Usage:
//
//   // registry.ts (each extension declares its own)
//   export type Message =
//     | { type: "capture-thread"; threadId: string }
//     | { type: "get-balance" }
//     | { type: "refresh-identity" };
//
//   export type MessageResponse =
//     | { type: "capture-thread:result"; ok: boolean; captured?: unknown }
//     | { type: "get-balance:result"; balance: number };
//
//   // caller side (e.g. side panel)
//   const bus = createMessageBus<Message, MessageResponse>();
//   const res = await bus.send({ type: "capture-thread", threadId: "abc" });
//
//   // receiver side (e.g. service worker)
//   bus.onMessage((msg, _sender) => {
//     if (msg.type === "capture-thread") {
//       // ...
//       return { type: "capture-thread:result", ok: true };
//     }
//   });

export interface MessageBus<TOut, TIn = TOut> {
  /**
   * Send a message to the extension's other contexts (service worker,
   * side panel, popup) and await a typed response.
   */
  send(message: TOut): Promise<TIn>;

  /**
   * Register a message handler. The handler can return a response
   * synchronously (object) or asynchronously (Promise). Returning
   * undefined means "no response for this message".
   *
   * Returns an unsubscribe function. Good practice in side panels that
   * can be unmounted and remounted.
   */
  onMessage(
    handler: (
      message: TOut,
      sender: chrome.runtime.MessageSender,
    ) => TIn | Promise<TIn> | undefined,
  ): () => void;
}

/**
 * Create a typed message bus over `chrome.runtime`. Both sender and
 * receiver pick the same generic arguments so messages and responses
 * are type-safe on both sides.
 */
export function createMessageBus<TOut, TIn = TOut>(): MessageBus<TOut, TIn> {
  return {
    send(message) {
      return chrome.runtime.sendMessage(message) as Promise<TIn>;
    },
    onMessage(handler) {
      const listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (
        message,
        sender,
        sendResponse,
      ) => {
        let result: TIn | Promise<TIn> | undefined;
        try {
          result = handler(message as TOut, sender);
        } catch (e) {
          // Surface synchronous handler errors to the sender, tagged so
          // consumers can narrow on them.
          sendResponse({
            __aithos_message_error__: true,
            message: (e as Error).message,
          });
          return false;
        }
        if (result === undefined) return false;
        if (result instanceof Promise) {
          result
            .then(sendResponse)
            .catch((e) =>
              sendResponse({
                __aithos_message_error__: true,
                message: (e as Error).message,
              }),
            );
          return true; // keep the channel open for the async reply
        }
        sendResponse(result);
        return false;
      };
      chrome.runtime.onMessage.addListener(listener);
      return () => chrome.runtime.onMessage.removeListener(listener);
    },
  };
}
