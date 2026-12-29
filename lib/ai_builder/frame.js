// Messages between the builder and its preview frame. Both sides are ours and share an origin, and each checks the other is who it expects.
const TAG = "geiger-preview";

export const postTo = (target, message) => target?.postMessage({ tag: TAG, ...message }, window.location.origin);

export function listenTo(source, handler) {
  const onMessage = (event) => {
    if (event.origin === window.location.origin && event.source === source() && event.data?.tag === TAG) handler(event.data);
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}

// Section ids on the event page, by the block they hold.
export function partIds(design) {
  const ids = (design?.blocks || []).map((block) => [`sec-${block.id}`, block.type]);
  return new Map([...ids, ["sec-top", "top"], ["tickets", "register"], ["sec-infographics", "infographics"], ["before-you-go", "guidelines"]]);
}
