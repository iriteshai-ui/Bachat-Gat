import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import mr from './mr';

const savedLang = typeof window !== 'undefined' ? window.localStorage.getItem('bg_erp_lang') : null;

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    mr: { translation: mr },
  },
  lng: savedLang === 'mr' ? 'mr' : 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang: 'en' | 'mr') {
  i18n.changeLanguage(lang);
  try {
    window.localStorage.setItem('bg_erp_lang', lang);
    document.documentElement.lang = lang;
  } catch {
    // ignore storage errors
  }
}

export default i18n;
