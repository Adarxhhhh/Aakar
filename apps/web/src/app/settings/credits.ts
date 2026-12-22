/** What the app is built on, for Settings, About. A test holds this to the dependencies and to `docs/NOTICE.md`. */
export interface Credit {
  /** The package's name, or the model's. */
  name: string;
  licence: string;
  /** What it does here, in a few plain words. */
  use: string;
}

export const CREDITS: readonly Credit[] = [
  { name: 'react', licence: 'MIT', use: 'the screens' },
  { name: 'react-dom', licence: 'MIT', use: 'the screens' },
  { name: 'i18next', licence: 'MIT', use: 'the words, ready to translate' },
  { name: 'react-i18next', licence: 'MIT', use: 'the words, ready to translate' },
  { name: 'dexie', licence: 'Apache-2.0', use: 'keeping boards in the browser' },
  { name: 'fflate', licence: 'MIT', use: 'reading and writing .zip files' },
  { name: 'zod', licence: 'MIT', use: 'checking every file and reply before it is used' },
  { name: 'fractional-indexing', licence: 'CC0-1.0', use: 'the order of shapes' },
  { name: 'roughjs', licence: 'MIT', use: 'the hand-drawn look' },
  { name: 'perfect-freehand', licence: 'MIT', use: 'the pencil' },
  { name: 'open-color', licence: 'MIT', use: 'the colours' },
  { name: '@fontsource-variable/inter', licence: 'OFL-1.1', use: 'the text of the screens' },
  { name: '@fontsource-variable/caveat', licence: 'OFL-1.1', use: 'the hand-drawn text on the board' },
  {
    name: '@fontsource-variable/fraunces',
    licence: 'OFL-1.1',
    use: 'the titles on the home screen and in dialogs',
  },
  { name: '@fontsource-variable/jetbrains-mono', licence: 'OFL-1.1', use: 'code and numbers' },
  {
    name: '@huggingface/transformers',
    licence: 'Apache-2.0',
    use: 'running the small model that reads meaning',
  },
  { name: '@mlc-ai/web-llm', licence: 'Apache-2.0', use: 'the optional model on your computer' },
  { name: 'Xenova/all-MiniLM-L6-v2', licence: 'Apache-2.0', use: 'the small model that reads meaning' },
];
