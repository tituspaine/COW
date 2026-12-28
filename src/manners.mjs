// Shared text rules for callsigns and every chat channel.
import { RegExpMatcher, TextCensor, englishDataset, englishRecommendedTransformers } from 'obscenity';
const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const censor = new TextCensor().setStrategy(({ matchLength }) => '•'.repeat(matchLength));
export const tidy = (text) => {
  const plain = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link removed]');
  const found = matcher.getAllMatches(plain);
  return found.length ? censor.applyTo(plain, found) : plain;
};
export const cleanName = (raw) => {
  const name =
    (typeof raw === 'string' ? raw : '')
      .replace(/[^\p{L}\p{N} _.-]/gu, '')
      .trim()
      .slice(0, 18) || 'Operator';
  return matcher.hasMatch(name) ? 'Operator' : name;
};
