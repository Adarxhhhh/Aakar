/** The release's number, from `package.json` at build time (see `vite.config.ts`). */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? 'development';
