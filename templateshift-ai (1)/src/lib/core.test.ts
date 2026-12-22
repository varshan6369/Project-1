import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  detectScriptHint,
  escapeXmlText,
  parseWordXmlPart,
  patchWordXmlInPlace,
  unescapeXmlText,
} from './docxXml';
import { computeWordDiff } from './diff';
import { auditDocument, chunkReferenceFiles, selectRelevantChunks } from './audit';
import { buildSectionsFromUnits } from './sectionBuilder';
import {
  classifyVisualAsset,
  pickClosestAspectRatio,
  sanitizeSvgMarkup,
} from './visualUtils';
import type { EvidenceCard, PreservationManifest, ReferenceFile, TemplateDocument } from '../types/workspace';

test('escapeXmlText and unescapeXmlText round-trip XML special chars', () => {
  const original = `Dr. A & B <Study "2026"> 'exact'`;
  const escaped = escapeXmlText(original);
  assert.equal(escaped, 'Dr. A &amp; B &lt;Study &quot;2026&quot;&gt; &apos;exact&apos;');
  assert.equal(unescapeXmlText(escaped), original);
});

test('detectScriptHint identifies Tamil and Devanagari accurately', () => {
  assert.equal(detectScriptHint('கிட்டப்பார்வை மற்றும் கண் சோர்வு'), 'Tamil');
  assert.equal(detectScriptHint('स्वास्थ्य सर्वेक्षण'), 'Hindi/Devanagari');
  assert.equal(detectScriptHint('Regular English text'), undefined);
});

test('parseWordXmlPart and patchWordXmlInPlace preserve styles, attributes, and untouched XML byte-for-byte', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" mc:Ignorable="w14 wp14">
  <w:body>
    <w:p w14:paraId="001A"><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>Screen-Time Myopia Study</w:t></w:r></w:p>
    <w:p w14:paraId="002B"><w:r><w:rPr><w:i/></w:rPr><w:t>St. Xavier College </w:t></w:r><w:r><w:t>of Nursing</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Myopia</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>40.8%</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body>
</w:document>`;

  const parsed = parseWordXmlPart(xml, 'word/document.xml', 'document', 'doc');
  assert.equal(parsed.tables.length, 1);
  assert.equal(parsed.tables[0].rows, 1);
  assert.equal(parsed.tables[0].cols, 2);
  assert.equal(parsed.units.length, 4);
  assert.equal(parsed.units[0].kind, 'heading');
  assert.equal(parsed.units[1].text, 'St. Xavier College of Nursing');
  assert.equal(parsed.units[2].kind, 'table_cell');

  const patched = patchWordXmlInPlace(xml, parsed.units, {
    [parsed.units[0].id]: '  Ergonomics & Posture <Study>  ',
    [parsed.units[2].id]: 'Neck Pain',
  });

  // Formatting, namespace, attributes, and untouched multi-run paragraph remain byte-for-byte identical
  assert.ok(patched.includes('mc:Ignorable="w14 wp14"'));
  assert.ok(patched.includes('<w:p w14:paraId="001A"><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">  Ergonomics &amp; Posture &lt;Study&gt;  </w:t></w:r></w:p>'));
  assert.ok(patched.includes('<w:p w14:paraId="002B"><w:r><w:rPr><w:i/></w:rPr><w:t>St. Xavier College </w:t></w:r><w:r><w:t>of Nursing</w:t></w:r></w:p>'));
  assert.ok(patched.includes('<w:t>Neck Pain</w:t>'));
  assert.ok(patched.includes('<w:t>40.8%</w:t>'));
});

test('JSZip DOCX round-trip keeps word/media bytes and styles.xml 100% identical', async () => {
  const mediaBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const stylesXml = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:styleId="Normal"/></w:styles>`;
  const docXml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Old topic</w:t></w:r></w:p></w:body></w:document>`;

  const zip = new JSZip();
  zip.file('word/media/emblem.png', mediaBytes);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/document.xml', docXml);

  const originalBuf = await zip.generateAsync({ type: 'uint8array' });
  const reloaded = await JSZip.loadAsync(originalBuf);
  const rawXml = await reloaded.file('word/document.xml')!.async('string');
  const parsed = parseWordXmlPart(rawXml, 'word/document.xml', 'document', 'doc');
  const patched = patchWordXmlInPlace(rawXml, parsed.units, { [parsed.units[0].id]: 'New topic' });
  reloaded.file('word/document.xml', patched);

  const exportedBuf = await reloaded.generateAsync({ type: 'uint8array' });
  const verify = await JSZip.loadAsync(exportedBuf);
  const exportedMedia = await verify.file('word/media/emblem.png')!.async('uint8array');
  const exportedStyles = await verify.file('word/styles.xml')!.async('string');
  const exportedDoc = await verify.file('word/document.xml')!.async('string');

  assert.deepEqual(exportedMedia, mediaBytes);
  assert.equal(exportedStyles, stylesXml);
  assert.ok(exportedDoc.includes('<w:t>New topic</w:t>'));
});

test('auditDocument catches banned leakages, skips kept certificates, verifies locked entities, evidence & action items', () => {
  const xmlUnits = parseWordXmlPart(
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Institutional Ethics Committee Approval Certificate</w:t></w:r></w:p>
      <w:p><w:r><w:t>Old myopia approval by Dr. Meenakshi Sundaram</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 1: Introduction</w:t></w:r></w:p>
      <w:p><w:r><w:t>This study explores ergonomics and residual myopia risk.</w:t></w:r></w:p>
      <w:p><w:r><w:t>Collected value: [Insert your collected data] and [Verify local figure]</w:t></w:r></w:p>
    </w:body></w:document>`,
    'word/document.xml',
    'document',
    'doc'
  );
  const sections = buildSectionsFromUnits(xmlUnits.units);
  assert.equal(sections[0].kind, 'certificate_or_approval');
  assert.equal(sections[0].sensitiveAction, 'keep_original');

  const tpl: TemplateDocument = {
    id: 't1',
    fileName: 'test.docx',
    format: 'docx',
    fileSizeBytes: 100,
    pageCount: 2,
    units: xmlUnits.units,
    sections,
    tables: [],
    assets: [
      {
        id: 'a1',
        path: 'word/media/emblem.png',
        name: 'emblem.png',
        mimeType: 'image/png',
        sizeBytes: 10,
        dataUrl: '',
        pageNumber: 1,
        kind: 'emblem_or_logo',
        category: 'LOGO_SEAL',
        locked: true,
        action: 'keep_original',
      },
      {
        id: 'a2',
        path: 'word/media/ethics_scan.png',
        name: 'ethics_scan.png',
        mimeType: 'image/png',
        sizeBytes: 10,
        dataUrl: '',
        pageNumber: 2,
        kind: 'approval_certificate',
        category: 'OFFICIAL_SCAN',
        locked: true,
        action: 'replace_placeholder',
      },
    ],
    quickDetectedNames: [],
    headerPreview: [],
    footerPreview: [],
    uploadedAt: new Date().toISOString(),
  };

  const manifest: PreservationManifest = {
    oldTopicSummary: 'Myopia study',
    bannedTerms: [{ id: 'b1', term: 'myopia', category: 'keyword', active: true }],
    lockedEntities: [{ id: 'l1', value: 'Dr. Meenakshi Sundaram', category: 'person_guide', locked: true }],
    placeholdersNeeded: [],
    keepExactNamesLocked: true,
    generatedAt: new Date().toISOString(),
    sourceModel: 'gemini-3-flash-preview',
  };

  const evidenceCards: EvidenceCard[] = [
    {
      id: 'ev1',
      keyFact: 'Ergonomic intervention reduces neck pain by 31%',
      authorYear: 'Kumar et al., 2024',
      journalOrSource: 'WHO Occupational Review',
      citationText: 'Kumar et al. (2024). WHO Occupational Review.',
      sourceType: 'web_search',
      included: true,
      verified: true,
    },
    {
      id: 'ev2',
      keyFact: 'Excluded secondary note',
      authorYear: 'Anon, 2020',
      journalOrSource: 'Blog',
      citationText: 'Anon (2020).',
      sourceType: 'web_search',
      included: false,
      verified: false,
    },
  ];

  const audit = auditDocument(tpl, manifest, {}, evidenceCards);
  // Only the Chapter 1 occurrence counts; the Ethics Certificate is kept original
  assert.equal(audit.leakages.length, 1);
  assert.equal(audit.leakages[0].term, 'myopia');
  assert.equal(audit.entityChecks[0].present, true);
  assert.equal(audit.placeholders.length, 1);
  assert.equal(audit.evidenceSourcesLinked, 1);
  // 1 locked entity + 2 locked visual assets (emblem + ethics_scan) = 3 total; ethics_scan marked placeholder -> 2 intact
  assert.equal(audit.lockedVisualsTotal, 3);
  assert.equal(audit.lockedVisualsIntact, 2);
  // 1 text placeholder unit + 1 official scan placeholder = 2 student action items
  assert.equal(audit.studentActionItemsCount, 2);
  assert.equal(audit.mediaOriginalCount, 2);
});

test('classifyVisualAsset strictly separates LOGO_SEAL, OFFICIAL_SCAN, and TOPIC_VISUAL', () => {
  const logo = classifyVisualAsset('word/media/college_emblem.png', 0, 1);
  assert.equal(logo.category, 'LOGO_SEAL');
  assert.equal(logo.locked, true);

  const scan = classifyVisualAsset('word/media/ethics_signature_scan.jpg', 1, 2);
  assert.equal(scan.category, 'OFFICIAL_SCAN');
  assert.equal(scan.locked, true);

  const chart = classifyVisualAsset('word/media/figure1_chart.png', 2, 3);
  assert.equal(chart.category, 'TOPIC_VISUAL');
  assert.equal(chart.locked, false);
});

test('pickClosestAspectRatio selects nearest supported aspect ratio', () => {
  assert.equal(pickClosestAspectRatio(1600, 900), '16:9');
  assert.equal(pickClosestAspectRatio(1200, 900), '4:3');
  assert.equal(pickClosestAspectRatio(1000, 1000), '1:1');
  assert.equal(pickClosestAspectRatio(800, 1200), '2:3');
});

test('sanitizeSvgMarkup removes scripts, event handlers, foreignObject, and external links', () => {
  const dirty = `Here is svg: <svg viewBox="0 0 100 100" onload="alert(1)"><script>evil()</script><foreignObject><div/></foreignObject><image href="https://evil.com/x.png"/><rect width="50" height="50" onclick="bad()" fill="#3730A3"/></svg> trailing`;
  const clean = sanitizeSvgMarkup(dirty);
  assert.ok(clean.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(clean.includes('width="200"'));
  assert.ok(clean.includes('height="200"'));
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('foreignObject'));
  assert.ok(!clean.includes('onload='));
  assert.ok(!clean.includes('onclick='));
  assert.ok(!clean.includes('https://evil.com'));
  assert.ok(clean.includes('<rect width="50" height="50" fill="#3730A3"/>'));
});

test('chunkReferenceFiles & selectRelevantChunks prioritize primary citation sources', () => {
  const refs: ReferenceFile[] = [
    {
      id: 'r1',
      name: 'secondary.txt',
      format: 'txt',
      sizeBytes: 100,
      wordCount: 20,
      pageCount: 1,
      text: 'General office wellness commentary about ergonomics and posture.',
      isPrimaryCitationSource: false,
      extractedAt: '',
    },
    {
      id: 'r2',
      name: 'primary.txt',
      format: 'txt',
      sizeBytes: 100,
      wordCount: 20,
      pageCount: 1,
      text: 'Primary WHO systematic review on ergonomics and lumbar support.',
      isPrimaryCitationSource: true,
      extractedAt: '',
    },
  ];

  const chunks = chunkReferenceFiles(refs, 200, 20);
  const picked = selectRelevantChunks(chunks, 'ergonomics lumbar', 1, 500);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].fileName, 'primary.txt');
});

test('computeWordDiff produces accurate equal/remove/add tokens', () => {
  const diff = computeWordDiff('Screen time causes myopia', 'Poor posture causes discomfort');
  assert.ok(diff.some((d) => d.type === 'remove' && d.value.includes('myopia')));
  assert.ok(diff.some((d) => d.type === 'add' && d.value.includes('discomfort')));
  assert.ok(diff.some((d) => d.type === 'equal' && d.value.includes('causes')));
});
