/** Minimal CSS/HTML text helpers for static layout regression tests. */

export interface CssBlock {
  prelude: string;
  body: string;
  declarations: Record<string, string>;
  children: CssBlock[];
}

export function parseCssBlocks(css: string): CssBlock[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const root: CssBlock = { prelude: '', body: '', declarations: {}, children: [] };
  const stack: CssBlock[] = [root];
  let textStart = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '{') {
      const prelude = clean.slice(textStart, i).trim();
      const block: CssBlock = { prelude, body: '', declarations: {}, children: [] };
      stack[stack.length - 1].children.push(block);
      stack.push(block);
      textStart = i + 1;
    } else if (ch === '}') {
      const block = stack.pop();
      if (block) {
        block.body = clean.slice(textStart, i).trim();
        block.declarations = parseCssDeclarations(block.body);
      }
      textStart = i + 1;
    }
  }
  return root.children;
}

export function parseCssDeclarations(body: string): Record<string, string> {
  const decls: Record<string, string> = {};
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim().replace(/\s+/g, ' ');
    if (prop) decls[prop] = value;
  }
  return decls;
}

function selectorList(prelude: string): string[] {
  return prelude
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

function walk(blocks: CssBlock[], fn: (block: CssBlock, parents: CssBlock[]) => void, parents: CssBlock[] = []): void {
  for (const block of blocks) {
    fn(block, parents);
    walk(block.children, fn, [...parents, block]);
  }
}

/** All rules whose selector list includes `selector`, optionally under a parent at-rule prelude match. */
export function findCssRules(
  blocks: CssBlock[],
  selector: string,
  parentPrelude?: RegExp,
): CssBlock[] {
  const normalized = selector.trim().replace(/\s+/g, ' ');
  const matches: CssBlock[] = [];
  walk(blocks, (block, parents) => {
    if (!selectorList(block.prelude).includes(normalized)) return;
    if (parentPrelude && !parents.some((p) => parentPrelude.test(p.prelude))) return;
    matches.push(block);
  });
  return matches;
}

export function findCssRule(
  blocks: CssBlock[],
  selector: string,
  parentPrelude?: RegExp,
): CssBlock | null {
  return findCssRules(blocks, selector, parentPrelude)[0] ?? null;
}

/** First at-rule (e.g. `@media (...)`) whose prelude matches. */
export function findAtRule(blocks: CssBlock[], prelude: RegExp): CssBlock | null {
  for (const block of blocks) {
    if (block.prelude.startsWith('@') && prelude.test(block.prelude)) return block;
    const nested = findAtRule(block.children, prelude);
    if (nested) return nested;
  }
  return null;
}

/** Class list of the first element whose tag matches `tag` and contains `attr` (e.g. `id="app-hud"`). */
export function elementClasses(html: string, tag: string, attr?: string): string[] | null {
  const attrPattern = attr ? `\\b${attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*` : '[^>]*';
  const tagPattern = new RegExp(`<${tag}\\b[^>]*${attrPattern}>`, 'i');
  const tagMatch = html.match(tagPattern);
  if (!tagMatch) return null;
  const classMatch = tagMatch[0].match(/\bclass="([^"]*)"/);
  if (!classMatch) return [];
  return classMatch[1].split(/\s+/).filter(Boolean);
}
