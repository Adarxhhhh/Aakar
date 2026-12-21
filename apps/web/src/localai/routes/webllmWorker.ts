/** The in-browser model's own thread (section 10.11): the library does its work here and the page stays free. */
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (message: MessageEvent) => handler.onmessage(message);

// A fetch that the page's policy refuses is reported with the address that was refused, so that a host the
// download is redirected to and that is not on the list can be seen and added by a person, not guessed at.
self.addEventListener('securitypolicyviolation', (event) => {
  self.postMessage({ aakarBlocked: (event as SecurityPolicyViolationEvent).blockedURI });
});
