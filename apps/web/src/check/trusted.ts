/** The page's policy for starting its own workers: one named policy for each, allowing exactly one address. */
interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(url: string): string },
  ): { createScriptURL(url: string): string };
}

const made = new Map<string, string>();

/** The CSP requires Trusted Types; this allows exactly one script URL for each policy, and is made once. */
export function trustedUrl(policy: string, url: string): string {
  const known = made.get(policy);
  if (known !== undefined) return known;
  const factory = (window as Window & { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  const made1 = factory?.createPolicy(policy, {
    createScriptURL: (asked) => {
      if (asked !== url) throw new TypeError('Unexpected worker URL');
      return asked;
    },
  });
  const address = made1 ? made1.createScriptURL(url) : url;
  made.set(policy, address);
  return address;
}
