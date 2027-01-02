// The two kuroshiro packages ship no types.
declare module 'kuroshiro' {
  export default class Kuroshiro {
    static Util: { kanaToRomaji(s: string, system?: string): string; hasKanji(s: string): boolean };
    init(analyzer: unknown): Promise<void>;
    convert(
      s: string,
      o?: { to?: 'hiragana' | 'katakana' | 'romaji'; mode?: 'normal' | 'spaced' | 'okurigana' | 'furigana'; romajiSystem?: string },
    ): Promise<string>;
  }
}
declare module 'kuromoji/src/dict/DynamicDictionaries.js' {
  export default class DynamicDictionaries {
    loadTrie(base: Int32Array, check: Int32Array): void;
    loadTokenInfoDictionaries(info: Uint8Array, pos: Uint8Array, map: Uint8Array): void;
    loadConnectionCosts(costs: Int16Array): void;
    loadUnknownDictionaries(unk: Uint8Array, pos: Uint8Array, map: Uint8Array, categories: Uint8Array, compatible: Uint32Array, invoke: Uint8Array): void;
  }
}
declare module 'kuromoji/src/Tokenizer.js' {
  import type { KuromojiToken } from 'kuromoji-token';
  import type DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
  export default class Tokenizer {
    constructor(dic: DynamicDictionaries);
    tokenize(s: string): KuromojiToken[];
  }
}
declare module 'kuromoji-token' {
  export interface KuromojiToken {
    surface_form: string;
    /** 1-based character position in the tokenised text; hand-made tokens in tests leave it out. */
    word_position?: number;
    basic_form: string;
    pos: string;
    pos_detail_1?: string;
    reading?: string;
    pronunciation?: string;
  }
}
