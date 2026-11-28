// Импорт и экспорт Markdown.
// 1) Экспорт «Встречи» — читаемый Markdown со служебными комментариями: импорт обратно без потерь.
// 2) Импорт обычного конспекта — эвристический разбор на секции и блоки. Ни одна строка не теряется:
//    нераспознанное становится текстом ведущего, а весь исходник сохраняется в meeting.source.
import { Meeting, Block, uid, type BlockType } from './schema.ts';

const MARK = 'vstrecha';

export function exportMarkdown(m: Meeting): string {
  const { sections, source, title, ...meta } = m;
  const out = [`# ${title}`, '', `<!-- ${MARK}:meeting ${JSON.stringify(meta)} -->`, ''];
  for (const s of sections) {
    out.push(`## ${s.title}`, '', `<!-- ${MARK}:section ${JSON.stringify({ id: s.id, ref: s.ref })} -->`, '');
    for (const b of s.blocks) {
      const { title: bt, body, ...rest } = b;
      out.push(`### ${bt || ' '}`.trimEnd(), '', `<!-- ${MARK}:block ${JSON.stringify(rest)} -->`, '');
      if (body.trim()) out.push(body.trim(), '');
    }
  }
  if (source.trim()) out.push(`<!-- ${MARK}:source`, source.replace(/-->/g, '--&gt;'), '-->', '');
  return out.join('\n');
}

const comment = (line: string, kind: string) => {
  const m = line.match(new RegExp(`^<!-- ${MARK}:${kind} (.*) -->$`));
  return m ? JSON.parse(m[1]) : null;
};

function importStructured(text: string): Meeting {
  const srcStart = text.indexOf(`<!-- ${MARK}:source`);
  const source = srcStart >= 0 ? text.slice(srcStart).replace(/^<!-- \S+\n/, '').replace(/\n-->\s*$/, '').replace(/--&gt;/g, '-->') : '';
  const lines = (srcStart >= 0 ? text.slice(0, srcStart) : text).split('\n');
  let title = '', meta: any = {};
  const sections: any[] = [];
  let block: any = null;
  const flush = () => { if (block) { block.body = block.body.join('\n').trim(); block = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('### ') || l === '###') {
      flush();
      const c2 = comment(lines[i + 2] ?? '', 'block'), c1 = comment(lines[i + 1] ?? '', 'block');
      block = { ...(c2 ?? c1 ?? { id: uid(), type: 'leader', visibility: 'leader' }), title: l.slice(4).trim(), body: [] };
      if (!sections.length) sections.push({ id: uid(), title: 'Секция', blocks: [] });
      sections.at(-1).blocks.push(block);
      i += c2 ? 2 : c1 ? 1 : 0;
    } else if (l.startsWith('## ')) {
      flush();
      const data = comment(lines[i + 2] ?? '', 'section') ?? {};
      sections.push({ id: data.id ?? uid(), ...(data.ref ? { ref: data.ref } : {}), title: l.slice(3).trim(), blocks: [] });
      if (data.id) i += 2;
    } else if (l.startsWith('# ') && !title) {
      title = l.slice(2).trim();
    } else if (comment(l, 'meeting')) {
      meta = comment(l, 'meeting');
    } else if (block) {
      block.body.push(l);
    }
  }
  flush();
  return Meeting.parse({ ...meta, title, sections, source });
}

/* ---------- Разбор обычного конспекта ---------- */

const HEADS: [RegExp, BlockType][] = [
  [/^вопросы по (тексту|писанию)\.?$/i, 'scripture-questions'],
  [/^(вопросы для (дискуссии|обсуждения|разогрева)|заключительные вопросы)\.?$/i, 'discussion-questions'],
  [/^основная мысль\.?$/i, 'big-idea'],
  [/^(вопрос лично себе|личное размышление)\.?$/i, 'reflection'],
  [/^утверждение для спора\.?$/i, 'statement'],
  [/^переход( к писанию)?\.?$/i, 'transition'],
  [/^(практическое задание|практическая дискуссия)\.?$/i, 'practice'],
  [/^молитва\.?$/i, 'prayer'],
];
const REF = /^(\d\s)?[А-ЯЁA-Z][а-яёa-z]+\.?\s+\d+:\d+([–-]\d+)?\.?$/;

function importPlain(text: string): Meeting {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const firstIdx = lines.findIndex(Boolean);
  const first = (lines[firstIdx] ?? '').replace(/^#+\s*/, '');
  const title = first.match(/«(.+)»/)?.[1] ?? (first || 'Импортированная встреча');
  const sections: { id: string; title: string; blocks: Block[] }[] = [{ id: uid(), title: 'Введение', blocks: [] }];
  let sectionNo = 0;
  let cur: { type: BlockType; title: string; lines: string[] } | null = null;

  const push = () => {
    if (!cur) return;
    const ls = cur.lines.filter(Boolean);
    const type = cur.type;
    const b: any = { id: uid(), type, title: cur.title, body: ls.join('\n\n'), visibility: 'leader' };
    if (type === 'scripture-questions' || type === 'discussion-questions') Object.assign(b, { items: ls, heading: cur.title, visibility: 'screen', body: '' });
    if (type === 'reflection') Object.assign(b, { heading: cur.title, text: ls[0], visibility: 'both', activity: { kind: 'reflection', prompt: ls[0] ?? '' } });
    if (type === 'statement') Object.assign(b, { heading: cur.title, text: ls[0], visibility: 'both', activity: { kind: 'agree', prompt: ls[0] ?? '' } });
    if (type === 'big-idea') Object.assign(b, { heading: cur.title, text: ls.at(-1), visibility: 'on-action' });
    if (ls.length || cur.title) sections.at(-1)!.blocks.push(Block.parse(b));
    cur = null;
  };

  for (let i = firstIdx + 1; i < lines.length; i++) {
    const l = lines[i];
    const heading = l.match(/^#{1,3}\s+(.+)$/)?.[1];
    const numbered = l.match(/^(\d+)\.\s+(.+)$/);
    if (heading || (numbered && +numbered[1] === sectionNo + 1)) {
      push();
      sectionNo = numbered ? +numbered[1] : sectionNo + 1;
      sections.push({ id: uid(), title: heading ?? numbered![2], blocks: [] });
      continue;
    }
    const known = HEADS.find(([re]) => re.test(l));
    if (known) { push(); cur = { type: known[1], title: l.replace(/\.$/, ''), lines: [] }; continue; }
    if (REF.test(l) && cur && cur.lines.length) {
      // Строка-ссылка после абзаца: предыдущий абзац — текст Писания.
      const text = cur.lines.pop()!;
      push();
      sections.at(-1)!.blocks.push(Block.parse({ id: uid(), type: 'scripture', title: l, ref: l.replace(/\.$/, ''), visibility: 'both', verses: [{ n: (l.match(/:(\d+)/) ?? [])[1] ?? '', text }] }));
      continue;
    }
    if (!cur) cur = { type: 'leader', title: '', lines: [] };
    cur.lines.push(l);
  }
  push();
  if (!sections[0].blocks.length) sections.shift();
  return Meeting.parse({ id: uid(), title, sections, source: text, status: 'draft' });
}

/** Импорт: структурированный Markdown «Встречи», JSON или обычный текст конспекта. */
export function importText(text: string): Meeting {
  const t = text.trim();
  if (t.startsWith('{')) {
    const data = JSON.parse(t);
    return Meeting.parse({ ...data, id: data.id ?? uid() });
  }
  if (t.includes(`<!-- ${MARK}:meeting`)) return importStructured(t);
  return importPlain(text);
}
