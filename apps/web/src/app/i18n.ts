import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { APP_NAME } from '../shared/appName';
import en from '../locales/en.json';

void i18next.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: en } },
  // React already renders every string as text.
  // The app's name is written once, in `shared/appName.ts`; a string says `{{appName}}`.
  interpolation: { escapeValue: false, defaultVariables: { appName: APP_NAME } },
});

export default i18next;
