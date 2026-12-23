function pdfEscape(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function renderBpPdfBlock(record, { x = 36, y = 700, width = 540, height = 56 } = {}) {
  if (!record) return '';
  const ts = record.timestamp ? record.timestamp.toLocaleString() : 'Unknown time';
  const flags = [record.ihb ? 'IHB' : null, record.mov ? 'MOV' : null].filter(Boolean).join(', ') || 'None';
  const model = record.modelLabel || 'OMRON BP786N';

  const line1 = `${model}  |  ${record.sys}/${record.dia} mmHg  |  Pulse: ${record.bpm} bpm  |  ${record.stage}`;
  const line2 = `MAP: ${record.map} mmHg   PP: ${record.pulsePressure} mmHg   SI: ${record.shockIndex}   RPP: ${record.rpp}   Flags: ${flags}   (${ts})`;

  return [
    'q',
    '0.95 0.96 0.98 rg',
    `${x} ${y} ${width} ${height} re f`,
    '0.75 0.78 0.82 RG 0.75 w',
    `${x} ${y} ${width} ${height} re S`,
    '0.10 0.12 0.16 rg',
    `BT /F2 10 Tf ${x + 10} ${y + height - 20} Td (${pdfEscape(line1)}) Tj ET`,
    '0.30 0.34 0.40 rg',
    `BT /F1 8.5 Tf ${x + 10} ${y + height - 38} Td (${pdfEscape(line2)}) Tj ET`,
    'Q',
  ].join('\n');
}
