import { describe, expect, it } from 'vitest';
import { headerCsp, headersFile, metaCsp } from './csp';

describe('content security policy', () => {
  it('never allows inline or evaluated code', () => {
    expect(headerCsp()).not.toMatch(/unsafe-inline|(?<!wasm-)unsafe-eval/);
  });
  it('lets WebAssembly be compiled, and nothing else evaluated', () => {
    expect(metaCsp()).toContain("script-src 'self' 'wasm-unsafe-eval';");
  });
  it('limits connections to the app, the loopback address and the hosts a model is fetched from', () => {
    expect(metaCsp()).toContain(
      "connect-src 'self' http://127.0.0.1:* https://huggingface.co https://us.aws.cdn.hf.co https://raw.githubusercontent.com;",
    );
  });
  it('lets a worker be made for the local model, by its own policy', () => {
    expect(metaCsp()).toContain('trusted-types aakar-sw aakar-check aakar-meaning aakar-model');
  });
  it('sends frame-ancestors only as a header', () => {
    expect(metaCsp()).not.toContain('frame-ancestors');
    expect(headersFile()).toContain("frame-ancestors 'none'");
  });
});
