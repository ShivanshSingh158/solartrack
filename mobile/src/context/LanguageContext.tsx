import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppLanguage, SOLAR_COPY } from "../i18n/solarCopy";
import { triggerHaptic } from "../api/secureVault";

const LANG_STORAGE_KEY = "@solartrack_lang_v1";

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  copy: (typeof SOLAR_COPY)[AppLanguage];
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  toggleLang: () => {},
  copy: SOLAR_COPY.en,
});

export function useAppLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>("en");

  useEffect(() => {
    AsyncStorage.getItem(LANG_STORAGE_KEY)
      .then((val) => {
        if (val === "hi" || val === "en") setLangState(val);
      })
      .catch(() => {});
  }, []);

  const setLang = useCallback((next: AppLanguage) => {
    triggerHaptic("light");
    setLangState(next);
    AsyncStorage.setItem(LANG_STORAGE_KEY, next).catch(() => {});
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLanguage = prev === "en" ? "hi" : "en";
      triggerHaptic("light");
      AsyncStorage.setItem(LANG_STORAGE_KEY, next).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      copy: SOLAR_COPY[lang],
    }),
    [lang, setLang, toggleLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};
