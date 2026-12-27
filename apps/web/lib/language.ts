/**
 * The languages Bella can be told to reply in, each by its own name, for whoever cannot read an
 * English one. The lines are what she says when one is picked, in the words of the old page.
 */
export const LANGUAGES = {
  en: {
    name: "English",
    line: "From now on we’ll talk in English. Tap the language button any time you’d like to change it.",
  },
  bn: {
    name: "বাংলা",
    line: "আমরা এবার বাংলা ভাষায় কথা বলবো। ভাষা পাল্টাতে হলে ওপরে বটন টা ট্যাপ করুন।",
  },
  hi: {
    name: "हिन्दी",
    line: "अब से हम हिन्दी में बात करेंगे। भाषा बदलनी हो तो कभी भी उस बटन पर टैप कीजिए।",
  },
  mr: {
    name: "मराठी",
    line: "आता आपण मराठीत बोलूया. भाषा बदलायची असेल तर कधीही त्या बटणावर टॅप करा.",
  },
} as const;

export type Language = keyof typeof LANGUAGES;
