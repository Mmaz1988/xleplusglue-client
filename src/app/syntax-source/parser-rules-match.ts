import { isUdPath, storeRefOfDiskPath } from '../liger-workspace/grammar-store-ref';

/** The comment heading each file of an assembled rule text (LigerConfigLoader.assemble). */
const FILE_HEADER = /^\/\/ ===== (.+) =====[ \t]*$/gm;

/** A parse that was not sent. Views show its message. */
export class ParseNotSent extends Error {}

/** Not sent because its rules are the other parser's. */
export class ParserRulesMismatch extends ParseNotSent {}

/**
 * Why `rules` cannot be used with the session's parser, or null when they can: UD rules match
 * nothing in an XLE parse, nor XLE rules in a UD one, which looks like a sentence without
 * meaning constructors. Judged by the files the rule text names, so by what a run really
 * sends; rules without file headers, or from outside the grammars, are let through.
 */
export function parserRulesMismatch(rules: string | null | undefined, ud: boolean): string | null {
  const files = [...(rules ?? '').matchAll(FILE_HEADER)].map(match => match[1])
    .filter(file => storeRefOfDiskPath(file));
  if (!files.length || files.some(file => isUdPath(file) === ud)) {
    return null;
  }
  return ud
    ? 'Not parsed: this session parses with UD, but the LiGER config is an XLE grammar\'s. Select a UD config, or switch UD off.'
    : 'Not parsed: this session parses with XLE, but the LiGER config is a UD one. Switch UD on, or select the grammar\'s config.';
}

/** What a view shows for a failed parse: a refusal's reason, else its own `message`. */
export function parseErrorText(error: unknown, message: string): string {
  return error instanceof ParseNotSent ? error.message : message;
}
