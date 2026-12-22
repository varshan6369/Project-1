import JSZip from 'jszip';
import { parseDocxArrayBuffer } from './docxEngine';
import type { ReferenceFile, TemplateDocument } from '../types/workspace';

/** Renders a crisp university crest PNG in browser for the sample .docx media folder */
function renderSampleEmblemPng(): Uint8Array | null {
  if (typeof document === 'undefined') return null;
  const size = 220;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);

  // Outer indigo ring
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 96, 0, Math.PI * 2);
  ctx.strokeStyle = '#312E81';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Inner thin ring
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 82, 0, Math.PI * 2);
  ctx.strokeStyle = '#6366F1';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Shield
  ctx.beginPath();
  ctx.moveTo(76, 68);
  ctx.lineTo(144, 68);
  ctx.lineTo(144, 118);
  ctx.quadraticCurveTo(144, 152, 110, 166);
  ctx.quadraticCurveTo(76, 152, 76, 118);
  ctx.closePath();
  ctx.fillStyle = '#EEF2FF';
  ctx.fill();
  ctx.strokeStyle = '#312E81';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Open book emblem lines inside shield
  ctx.beginPath();
  ctx.moveTo(92, 118);
  ctx.quadraticCurveTo(110, 110, 110, 122);
  ctx.quadraticCurveTo(110, 110, 128, 118);
  ctx.strokeStyle = '#312E81';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(110, 96);
  ctx.lineTo(110, 126);
  ctx.stroke();

  // Top star/laurel label
  ctx.fillStyle = '#312E81';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('EST. 1968', 110, 52);
  ctx.font = 'bold 9.5px sans-serif';
  ctx.fillText('HEALTH SCIENCES', 110, 180);

  const dataUrl = canvas.toDataURL('image/png');
  const b64 = dataUrl.split(',')[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Renders a clean sample topic chart PNG so Step 3 Visuals Studio shows a real TOPIC_VISUAL slot */
function renderSampleChartPng(): Uint8Array | null {
  if (typeof document === 'undefined') return null;
  const w = 680;
  const h = 420;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Screen-Time Exposure & Eye Strain (Old Template Chart)', 36, 48);
  ctx.fillStyle = '#64748B';
  ctx.font = '13px sans-serif';
  ctx.fillText('Sample TOPIC_VISUAL slot — eligible for AI regeneration in Step 3', 36, 72);

  const bars = [
    { label: '< 2 hrs', val: 20.0, color: '#94A3B8' },
    { label: '2–4 hrs', val: 39.2, color: '#6366F1' },
    { label: '> 4 hrs', val: 40.8, color: '#312E81' },
  ];

  const baseY = 330;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(60, baseY);
  ctx.lineTo(620, baseY);
  ctx.stroke();

  bars.forEach((b, i) => {
    const x = 120 + i * 170;
    const bh = b.val * 4.6;
    ctx.fillStyle = b.color;
    ctx.fillRect(x, baseY - bh, 96, bh);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${b.val.toFixed(1)}%`, x + 48, baseY - bh - 10);
    ctx.fillStyle = '#334155';
    ctx.font = '14px sans-serif';
    ctx.fillText(b.label, x + 48, baseY + 26);
  });

  const dataUrl = canvas.toDataURL('image/png');
  const b64 = dataUrl.split(',')[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/emblem_logo.png"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:outlineLvl w:val="0"/><w:spacing w:before="240" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1E293B"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:outlineLvl w:val="1"/><w:spacing w:before="180" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="312E81"/></w:rPr>
  </w:style>
</w:styles>`;

const SETTINGS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:zoom w:percent="100"/>
</w:settings>`;

const HEADER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="right"/></w:pPr>
    <w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>St. Xavier College of Nursing, Chennai · M.Sc. Dissertation 2025</w:t></w:r>
  </w:p>
</w:hdr>`;

const FOOTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>Department of Community Health Nursing · Tamil Nadu Dr. M.G.R. Medical University</w:t></w:r>
  </w:p>
</w:ftr>`;

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>A Descriptive Study to Assess the Prevalence of Screen-Time Induced Myopia and Eye Strain Among Urban School Adolescents in Chennai</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:t>Dissertation submitted to The Tamil Nadu Dr. M.G.R. Medical University, Chennai</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Submitted by: Ms. Ananya Krishnan · Reg. No. 302214098</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:t>Under the guidance of Dr. Meenakshi Sundaram, M.Sc. (N), Ph.D., Professor</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:t>St. Xavier College of Nursing, Adyar, Chennai · Academic Year 2024–2025</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Institutional Ethics Committee Approval Certificate</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>This is to certify that the research protocol titled &quot;Prevalence of Screen-Time Induced Myopia and Eye Strain Among Urban School Adolescents in Chennai&quot; submitted by Ms. Ananya Krishnan was reviewed and approved by Dr. Rajeshwari Nair, Dean, St. Xavier College of Nursing. Ethics Ref: SXCN/IEC/2024/118.</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Abstract</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Digital device exposure among urban adolescents has increased markedly following blended schooling. This cross-sectional descriptive study evaluated the prevalence of screen-time induced myopia, dry eye symptoms, and digital eye strain among 240 school students aged 13 to 17 years across three urban schools in Chennai. Data were gathered using a structured visual fatigue questionnaire and Snellen visual acuity screening chart. Results indicated that prolonged smartphone usage exceeding four hours daily was strongly associated with progressive refractive error and asthenopia.</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Chapter 1: Introduction</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Uncorrected refractive error and digital eye strain (computer vision syndrome) represent growing pediatric ophthalmic priorities worldwide. Adolescents spending excessive hours on smartphones and tablets at close viewing distances experience reduced blink rates, accommodative spasm, and elevated risk of axial myopia progression. Early school-based vision screening and ergonomic counseling (the 20-20-20 rule) remain cornerstone preventive strategies endorsed by community health nurses.</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>1.1 Operational Definitions</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Digital Eye Strain: Ocular and visual symptoms including blurred vision, dry eyes, headache, and ocular fatigue attributable to sustained near-distance screen viewing exceeding two continuous hours. Myopia: Refractive error defined by spherical equivalent less than or equal to -0.50 diopters on screening refraction.</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Chapter 4: Data Analysis and Interpretation</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Table 1 summarizes the baseline demographic distribution and screen-time exposure categories collected during the ocular screening phase (N = 240 adolescents).</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr>
      <w:tr>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Variable</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Category</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Frequency (n)</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Percentage (%)</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Daily Screen Duration</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Less than 2 hours</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>48</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>20.0%</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Daily Screen Duration</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>2 to 4 hours</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>94</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>39.2%</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Daily Screen Duration</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>More than 4 hours</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>98</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>40.8%</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p>
      <w:r><w:rPr><w:i/></w:rPr><w:t>Figure 1: Distribution of ocular fatigue scores across daily smartphone usage bands (replace with topic-specific SVG chart).</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>References</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>1. Holden BA, Fricke TR, Wilson DA, et al. Global prevalence of myopia and high myopia and temporal trends from 2000 through 2050. Ophthalmology. 2016;123(5):1036-1042.</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>2. Sheppard AL, Wolffsohn JS. Digital eye strain: prevalence, measurement and amelioration. BMJ Open Ophthalmology. 2018;3(1):e000146.</w:t></w:r>
    </w:p>
    <w:p><w:r><w:br w:type="page"/></w:r></w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Appendix A: Informed Consent Form (Tamil)</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>திரை நேரம் காரணமாக ஏற்படும் கிட்டப்பார்வை மற்றும் கண் சோர்வை மதிப்பிடுவதற்கான இந்த ஆய்வில் பங்கேற்க எனது முழு சம்மதத்தைத் தெரிவிக்கிறேன்.</w:t></w:r>
    </w:p>

    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
      <w:headerReference w:type="default" r:id="rId3"/>
      <w:footerReference w:type="default" r:id="rId4"/>
    </w:sectPr>
  </w:body>
</w:document>`;

export async function createSampleDocxTemplate(): Promise<TemplateDocument> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES_XML);
  zip.file('_rels/.rels', ROOT_RELS_XML);
  zip.file('word/_rels/document.xml.rels', DOC_RELS_XML);
  zip.file('word/styles.xml', STYLES_XML);
  zip.file('word/settings.xml', SETTINGS_XML);
  zip.file('word/header1.xml', HEADER_XML);
  zip.file('word/footer1.xml', FOOTER_XML);
  zip.file('word/document.xml', DOCUMENT_XML);

  const emblemPng = renderSampleEmblemPng();
  if (emblemPng) {
    zip.file('word/media/emblem_logo.png', emblemPng);
  }
  const chartPng = renderSampleChartPng();
  if (chartPng) {
    zip.file('word/media/figure1_chart.png', chartPng);
  }

  const buffer = await zip.generateAsync({ type: 'arraybuffer' });
  return parseDocxArrayBuffer(buffer, 'Sample_MSc_Thesis_Myopia_Template.docx', true);
}

export function createSampleReferenceFile(): ReferenceFile {
  const text = `Brief Evidence Summary: Workplace Ergonomics & Musculoskeletal Discomfort Among IT Professionals (2024)

Background:
Rapid adoption of prolonged sedentary workstation setups in urban technology parks has contributed to elevated rates of work-related musculoskeletal disorders (WMSDs), particularly affecting the cervical spine, lower back, and wrists.

Key Reported Findings (Secondary Literature):
1. Systematic reviews estimate the 12-month prevalence of neck and low back discomfort among full-time desk-based software professionals ranges between 54% and 68% globally (Côté et al., 2022; WHO Healthy Workplaces Brief, 2023).
2. Workstations lacking adjustable lumbar support and monitor eye-level alignment are associated with significantly higher odds of cervical pain compared to ergonomically configured desks.
3. Structured micro-break interventions (2-minute mobility pauses every 45 minutes) combined with brief ergonomic coaching consistently reduce self-reported visual and musculoskeletal fatigue scores over 8–12 weeks.

Note: These are literature-derived benchmarks only. Primary participant data from the current study site must be inserted directly by the investigator before submission.`;

  return {
    id: 'ref-sample-ergo',
    name: 'IT_Ergonomics_Evidence_Summary_2024.txt',
    format: 'txt',
    sizeBytes: text.length,
    wordCount: text.trim().split(/\s+/).length,
    pageCount: 1,
    text,
    isPrimaryCitationSource: true,
    extractedAt: new Date().toISOString(),
  };
}
