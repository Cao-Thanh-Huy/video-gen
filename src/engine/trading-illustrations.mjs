import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const INK = '#1E1C1A';
const AMBER = '#F59E0B';
const AMBER_SOFT = '#FEF3C7';
const RED = '#DC2626';
const RED_SOFT = '#FEE2E2';

function wrapSvg(inner) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
  <rect x="0" y="0" width="960" height="720" fill="#FFFFFF"/>
  ${inner}
</svg>`;
}

export const TRADING_SVG_TEMPLATES = Object.freeze([
  {
    file: 'sl-scissors-cut.png',
    title: 'Robot cắt lỗ dứt khoát (-1R Stop Loss)',
    svg: wrapSvg(`
      <path d="M 110 622 Q 480 616 850 622" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
      <path d="M 485 505 Q 665 568 835 505" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 505 520 Q 665 592 815 520" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
      <path d="M 545 528 L 560 554 M 605 538 L 612 566 M 665 542 L 665 568 M 725 538 L 718 566 M 780 528 L 765 554" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <line x1="485" y1="505" x2="485" y2="620" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <line x1="835" y1="505" x2="835" y2="620" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <circle cx="485" cy="500" r="10" fill="${AMBER}" stroke="${INK}" stroke-width="5"/>
      <circle cx="835" cy="500" r="10" fill="${AMBER}" stroke="${INK}" stroke-width="5"/>

      <path d="M 675 95 L 675 235" fill="none" stroke="${INK}" stroke-width="6" stroke-dasharray="10 8" stroke-linecap="round"/>
      <path d="M 642 222 L 622 204 M 646 248 L 620 258 M 706 218 L 728 202 M 708 246 L 732 256" fill="none" stroke="${RED}" stroke-width="6" stroke-linecap="round"/>
      <g transform="translate(675, 345) rotate(8)">
        <line x1="0" y1="-88" x2="0" y2="-45" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <rect x="-26" y="-45" width="52" height="118" rx="8" fill="${RED}" stroke="${INK}" stroke-width="6.5"/>
        <rect x="-15" y="-32" width="12" height="92" rx="4" fill="${RED_SOFT}" opacity="0.55"/>
        <line x1="0" y1="73" x2="0" y2="112" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
      </g>

      <g transform="translate(275, 390)">
        <path d="M -92 -135 C -92 -232, 92 -232, 92 -135" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>
        <rect x="-110" y="-158" width="30" height="68" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
        <rect x="80" y="-158" width="30" height="68" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
        <rect x="-82" y="-195" width="164" height="126" rx="34" fill="#FFFFFF" stroke="${INK}" stroke-width="7"/>
        <rect x="-62" y="-175" width="124" height="86" rx="22" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="5"/>
        <path d="M -36 -138 Q -22 -152 -8 -138" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <path d="M 8 -138 Q 22 -152 36 -138" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <path d="M -18 -112 Q 0 -98 18 -112" fill="none" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/>
        <line x1="0" y1="-195" x2="0" y2="-224" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <circle cx="0" cy="-232" r="12" fill="${AMBER}" stroke="${INK}" stroke-width="5.5"/>
        <rect x="-74" y="-58" width="148" height="162" rx="28" fill="#FFFFFF" stroke="${INK}" stroke-width="7"/>
        <rect x="-42" y="-26" width="84" height="58" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="5"/>
        <path d="M -22 4 L -6 18 L 24 -10" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="-48" y="104" width="30" height="98" rx="10" fill="#FFFFFF" stroke="${INK}" stroke-width="6.5"/>
        <rect x="18" y="104" width="30" height="98" rx="10" fill="#FFFFFF" stroke="${INK}" stroke-width="6.5"/>
        <rect x="-60" y="196" width="54" height="28" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
        <rect x="6" y="196" width="54" height="28" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
        <path d="M 74 -15 C 122 -28, 165 -98, 212 -142" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round"/>
        <path d="M 74 -15 C 122 -28, 165 -98, 212 -142" fill="none" stroke="#FFFFFF" stroke-width="14" stroke-linecap="round"/>
        <circle cx="218" cy="-146" r="22" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
      </g>

      <g transform="translate(540, 240)">
        <path d="M 0 -8 L 152 -42 L 138 -12 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
        <path d="M 0 8 L 152 38 L 138 8 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
        <circle cx="18" cy="0" r="10" fill="${RED}" stroke="${INK}" stroke-width="5"/>
        <circle cx="-46" cy="-26" r="26" fill="none" stroke="${RED}" stroke-width="13"/>
        <circle cx="-46" cy="-26" r="26" fill="none" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="-46" cy="28" r="26" fill="none" stroke="${RED}" stroke-width="13"/>
        <circle cx="-46" cy="28" r="26" fill="none" stroke="${INK}" stroke-width="5.5"/>
      </g>
    `)
  },
  {
    file: 'tp-breakout-chest.png',
    title: 'Breakout nhiều tầng chốt lời ban đêm (+TP)',
    svg: wrapSvg(`
      <path d="M 215 112 A 64 64 0 1 0 288 205 A 50 50 0 1 1 215 112 Z" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
      <path d="M 212 162 Q 224 170 234 160" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="152" cy="115" r="6" fill="${AMBER}" stroke="${INK}" stroke-width="3.5"/>
      <circle cx="315" cy="110" r="5" fill="${AMBER}" stroke="${INK}" stroke-width="3.5"/>

      <line x1="175" y1="225" x2="355" y2="225" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 355 225 L 408 265" fill="none" stroke="${RED}" stroke-width="7" stroke-linecap="round"/>
      <line x1="435" y1="225" x2="625" y2="225" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>

      <line x1="255" y1="322" x2="435" y2="322" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 435 322 L 488 362" fill="none" stroke="${RED}" stroke-width="7" stroke-linecap="round"/>
      <line x1="515" y1="322" x2="705" y2="322" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>

      <line x1="335" y1="418" x2="515" y2="418" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <path d="M 515 418 L 568 458" fill="none" stroke="${RED}" stroke-width="7" stroke-linecap="round"/>
      <line x1="595" y1="418" x2="785" y2="418" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>

      <path d="M 392 128 C 392 185, 392 238, 392 272" fill="none" stroke="${AMBER}" stroke-width="11" stroke-linecap="round"/>
      <path d="M 392 128 C 392 185, 392 238, 392 272" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <polygon points="392,292 372,258 412,258" fill="${AMBER}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>

      <path d="M 472 232 C 472 288, 472 335, 472 368" fill="none" stroke="${AMBER}" stroke-width="11" stroke-linecap="round"/>
      <path d="M 472 232 C 472 288, 472 335, 472 368" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <polygon points="472,388 452,354 492,354" fill="${AMBER}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>

      <path d="M 552 332 C 552 392, 552 442, 552 478" fill="none" stroke="${AMBER}" stroke-width="12" stroke-linecap="round"/>
      <path d="M 552 332 C 552 392, 552 442, 552 478" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <polygon points="552,498 530,462 574,462" fill="${AMBER}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>

      <g transform="translate(565, 555)">
        <path d="M -135 -45 L -165 -68 M 135 -45 L 165 -68 M 0 -105 L 0 -132" fill="none" stroke="${AMBER}" stroke-width="7" stroke-linecap="round"/>
        <path d="M -112 -22 C -112 -96, 112 -96, 112 -22 Z" fill="${RED_SOFT}" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
        <rect x="-112" y="-30" width="224" height="22" rx="6" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
        <circle cx="-62" cy="-20" r="24" fill="${AMBER}" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="-18" cy="-30" r="26" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="28" cy="-26" r="25" fill="${AMBER}" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="68" cy="-16" r="22" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="0" cy="-10" r="24" fill="${AMBER}" stroke="${INK}" stroke-width="5.5"/>
        <rect x="-116" y="-4" width="232" height="94" rx="14" fill="#FFFFFF" stroke="${INK}" stroke-width="7"/>
        <rect x="-116" y="34" width="232" height="18" fill="${AMBER}" stroke="${INK}" stroke-width="5"/>
        <rect x="-24" y="14" width="48" height="48" rx="10" fill="${RED}" stroke="${INK}" stroke-width="5.5"/>
        <circle cx="0" cy="36" r="8" fill="#FFFFFF" stroke="${INK}" stroke-width="4"/>
      </g>
    `)
  },
  {
    file: 'wick-sweep-lens.png',
    title: 'Kính lúp soi râu nến quét SL trượt giá (Slippage)',
    svg: wrapSvg(`
      <line x1="95" y1="510" x2="590" y2="510" stroke="${RED}" stroke-width="6" stroke-dasharray="16 12" stroke-linecap="round"/>
      <circle cx="105" cy="510" r="11" fill="${RED}" stroke="${INK}" stroke-width="5"/>
      <circle cx="585" cy="510" r="11" fill="${RED}" stroke="${INK}" stroke-width="5"/>

      <circle cx="355" cy="340" r="205" fill="#FFFFFF" stroke="${INK}" stroke-width="11"/>
      <circle cx="355" cy="340" r="184" fill="${AMBER_SOFT}" opacity="0.28" stroke="${INK}" stroke-width="4"/>
      <path d="M 218 228 A 162 162 0 0 1 320 172" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>

      <line x1="355" y1="205" x2="355" y2="255" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <rect x="312" y="255" width="86" height="135" rx="10" fill="${AMBER}" stroke="${INK}" stroke-width="7"/>
      <line x1="355" y1="390" x2="355" y2="505" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
      <circle cx="355" cy="508" r="14" fill="none" stroke="${RED}" stroke-width="5"/>
      <path d="M 326 488 L 312 476 M 384 488 L 398 476" fill="none" stroke="${RED}" stroke-width="5.5" stroke-linecap="round"/>

      <line x1="208" y1="485" x2="112" y2="598" stroke="${INK}" stroke-width="32" stroke-linecap="round"/>
      <line x1="208" y1="485" x2="112" y2="598" stroke="${AMBER}" stroke-width="18" stroke-linecap="round"/>

      <path d="M 525 445 C 610 380, 685 275, 765 145" fill="none" stroke="${INK}" stroke-width="24" stroke-linecap="round"/>
      <path d="M 525 445 C 610 380, 685 275, 765 145" fill="none" stroke="${AMBER}" stroke-width="13" stroke-linecap="round"/>
      <polygon points="798,96 720,145 786,192" fill="${AMBER}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
      <path d="M 650 370 L 705 295 M 735 335 L 780 265" fill="none" stroke="${RED}" stroke-width="6" stroke-linecap="round"/>
    `)
  },
  {
    file: 'vps-single-chart.png',
    title: 'Buông bàn phím — Khóa 1 Chart VPS để kỷ luật vận hành',
    svg: wrapSvg(`
      <rect x="85" y="515" width="790" height="32" rx="10" fill="${AMBER_SOFT}" stroke="${INK}" stroke-width="6.5"/>
      <rect x="130" y="547" width="28" height="92" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
      <rect x="802" y="547" width="28" height="92" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>

      <g transform="translate(275, 360)">
        <path d="M -98 -65 L -126 145 L -70 145" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M -78 155 C -76 48, -46 12, 0 12 C 46 12, 78 48, 82 155 Z" fill="${AMBER}" stroke="${INK}" stroke-width="6.5" stroke-linejoin="round"/>
        <path d="M -26 12 L 0 42 L 26 12" fill="#FFFFFF" stroke="${INK}" stroke-width="5.5" stroke-linejoin="round"/>
        <circle cx="-6" cy="-58" r="56" fill="#FFFFFF" stroke="${INK}" stroke-width="6.5"/>
        <path d="M -60 -70 C -58 -126, 26 -132, 50 -82 C 32 -98, -18 -98, -60 -70 Z" fill="${INK}"/>
        <path d="M -28 -58 Q -16 -68 -4 -58" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
        <path d="M 10 -58 Q 22 -68 34 -58" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
        <path d="M -14 -32 Q 4 -20 20 -34" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>

        <path d="M 46 68 C 92 86, 118 76, 134 52" fill="none" stroke="${INK}" stroke-width="22" stroke-linecap="round"/>
        <path d="M 46 68 C 92 86, 118 76, 134 52" fill="none" stroke="${AMBER}" stroke-width="11" stroke-linecap="round"/>
        <rect x="122" y="14" width="52" height="58" rx="10" fill="#FFFFFF" stroke="${INK}" stroke-width="5.5"/>
        <path d="M 174 26 C 194 26, 194 56, 174 56" fill="none" stroke="${INK}" stroke-width="5.5"/>
        <path d="M 136 2 Q 128 -18 142 -32 M 158 2 Q 150 -18 164 -32" fill="none" stroke="${RED}" stroke-width="4.5" stroke-linecap="round"/>
      </g>

      <rect x="520" y="295" width="295" height="190" rx="18" fill="#FFFFFF" stroke="${INK}" stroke-width="7"/>
      <rect x="540" y="315" width="255" height="145" rx="10" fill="${AMBER_SOFT}" opacity="0.45" stroke="${INK}" stroke-width="4.5"/>
      <path d="M 562 425 L 615 396 L 656 410 L 718 355 L 772 340" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="772" cy="340" r="8" fill="${RED}" stroke="${INK}" stroke-width="4"/>
      <rect x="652" y="485" width="32" height="30" fill="#FFFFFF" stroke="${INK}" stroke-width="5.5"/>
      <rect x="605" y="505" width="126" height="12" rx="6" fill="${INK}"/>

      <path d="M 580 232 C 538 232, 518 195, 542 168 C 546 122, 608 106, 646 132 C 676 102, 745 112, 760 156 C 794 166, 792 230, 748 232 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
      <path d="M 642 162 L 642 142 C 642 122, 686 122, 686 142 L 686 162" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round"/>
      <rect x="630" y="162" width="68" height="54" rx="12" fill="${AMBER}" stroke="${INK}" stroke-width="6"/>
      <circle cx="664" cy="186" r="8" fill="${RED}" stroke="${INK}" stroke-width="4"/>
      <path d="M 665 236 L 665 292" fill="none" stroke="${RED}" stroke-width="5.5" stroke-dasharray="8 8" stroke-linecap="round"/>
    `)
  }
]);

/**
 * Sinh các tranh minh họa Trading phong cách bút dạ Web5Ngay (I1) dạng PNG 960x720 nền trắng #FFFFFF
 */
export async function renderTradingIllustrations(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const generated = [];
  for (const tpl of TRADING_SVG_TEMPLATES) {
    const outPath = path.join(outDir, tpl.file);
    await sharp(Buffer.from(tpl.svg, 'utf8')).png().toFile(outPath);
    generated.push(outPath);
  }
  return generated;
}
