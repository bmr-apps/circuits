// 표준 기호 회로도 — 회로를 전원 → 소자 → 접지 순서로 펼쳐 표준 기호로 그린다.
// 병렬 회로는 가지를 두 줄로 그린다. 회로도 안의 스위치는 눌러서 끌 수 있다(양방향 연동).
import { partById } from './circuit.js';

const PAPER = '#fffdf6';
const L = 120, R = 560, T = 80, B = 280;
const BRANCH_Y = 138;          // 병렬 두 번째 가지

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function mask(x, y, w, h) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${PAPER}"/>`;
}

const NAMES = {
  resistor: '저항', lamp: '전구', led: 'LED', switch: '스위치', button: '버튼', buzzer: '부저',
  servo: '서보모터', motor: '모터',
};

function mA(I) {
  const v = (I || 0) * 1000;
  return v > 0.0005 ? (v < 10 ? v.toFixed(1) : v.toFixed(0)) + ' mA' : '0 mA';
}

function symbol(part, cx, y, an) {
  const I = an?.el?.get(part.id)?.I || 0;
  const hw = 44;
  const g = [];
  const wire = (d) => `<path class="sch-wire" d="${d}"/>`;
  const name = (t) => `<text class="sch-name" x="${cx}" y="${y + 38}" text-anchor="middle">${t}</text>`;
  const val = (t) => `<text class="sch-val" x="${cx}" y="${y + 56}" text-anchor="middle">${t}</text>`;
  switch (part.type) {
    case 'resistor': {
      const v = Number(part.props?.value) || 220;
      g.push(mask(cx - hw - 4, y - 20, hw * 2 + 8, 40));
      g.push(wire(`M${cx - hw} ${y}H${cx + hw}`));
      g.push(`<path class="sch-sym" d="M${cx - 30} ${y}l4 -11l8 22l8 -22l8 22l8 -22l4 11"/>`);
      g.push(name('저항'));
      g.push(val(`${v >= 1000 ? v / 1000 + ' kΩ' : v + ' Ω'}${I > 0.0002 ? ' · ' + mA(I) : ''}`));
      break;
    }
    case 'lamp': {
      g.push(mask(cx - 24, y - 22, 48, 44));
      g.push(wire(`M${cx - hw} ${y}H${cx - 17}M${cx + 17} ${y}H${cx + hw}`));
      g.push(`<circle class="sch-sym${I > 0.0002 ? ' hot' : ''}" cx="${cx}" cy="${y}" r="16"/>`);
      g.push(`<path class="sch-sym" d="M${cx - 11} ${y - 11}L${cx + 11} ${y + 11}M${cx - 11} ${y + 11}L${cx + 11} ${y - 11}"/>`);
      g.push(name('전구'));
      g.push(val(mA(I)));
      break;
    }
    case 'led': {
      g.push(mask(cx - 26, y - 24, 52, 48));
      g.push(wire(`M${cx - hw} ${y}H${cx - 14}M${cx + 8} ${y}H${cx + hw}`));
      g.push(`<path class="sch-sym${I > 0.0002 ? ' hot' : ''}" d="M${cx - 14} ${y - 14}L${cx + 8} ${y}L${cx - 14} ${y + 14}Z"/>`);
      g.push(`<path class="sch-sym" d="M${cx + 8} ${y - 15}V${y + 15}"/>`);
      g.push(`<path class="sch-sym" d="M${cx + 14} ${y - 15}l9 -9M${cx + 14} ${y - 6}l9 -9"/>`);
      g.push(name('LED'));
      g.push(val(mA(I)));
      break;
    }
    case 'switch': {
      const on = !!part.props?.on;
      g.push(mask(cx - hw - 4, y - 26, hw * 2 + 8, 36));
      g.push(wire(`M${cx - hw} ${y}H${cx - 16}M${cx + 16} ${y}H${cx + hw}`));
      g.push(`<circle class="sch-dot" cx="${cx - 16}" cy="${y}" r="3.2"/><circle class="sch-dot" cx="${cx + 16}" cy="${y}" r="3.2"/>`);
      g.push(on
        ? `<path class="sch-sym hot" d="M${cx - 16} ${y}H${cx + 16}"/>`
        : `<path class="sch-sym" d="M${cx - 16} ${y}L${cx + 18} ${y - 22}"/>`);
      g.push(name('스위치'));
      g.push(val(on ? '닫힘 · 흐름' : '열림 · 끊김'));
      break;
    }
    case 'button': {
      const on = !!part.props?.pressed;
      g.push(mask(cx - hw - 4, y - 30, hw * 2 + 8, 44));
      g.push(wire(`M${cx - hw} ${y}H${cx - 16}M${cx + 16} ${y}H${cx + hw}`));
      g.push(`<circle class="sch-dot" cx="${cx - 16}" cy="${y}" r="3.2"/><circle class="sch-dot" cx="${cx + 16}" cy="${y}" r="3.2"/>`);
      g.push(`<path class="sch-sym${on ? ' hot' : ''}" d="M${cx - 16} ${y}V${y - 10}H${cx + 16}V${y}M${cx} ${y - 10}V${y - 20}"/>`);
      g.push(name('버튼'));
      g.push(val(on ? '눌림' : '떼짐'));
      break;
    }
    case 'buzzer': {
      g.push(mask(cx - 24, y - 22, 48, 44));
      g.push(wire(`M${cx - hw} ${y}H${cx - 18}M${cx + 18} ${y}H${cx + hw}`));
      g.push(`<path class="sch-sym${I > 0.001 ? ' hot' : ''}" d="M${cx - 18} ${y}a18 18 0 0 1 36 0z"/>`);
      g.push(name('부저'));
      g.push(val(I > 0.001 ? '♪ ' + mA(I) : '조용함'));
      break;
    }
    default: {
      g.push(mask(cx - 26, y - 20, 52, 40));
      g.push(wire(`M${cx - hw} ${y}H${cx - 18}M${cx + 18} ${y}H${cx + hw}`));
      g.push(`<rect class="sch-sym" x="${cx - 18}" y="${y - 12}" width="36" height="24"/>`);
      g.push(name(esc(NAMES[part.type] || '부품')));
      g.push(val(part.type === 'servo' ? (part.props?.angle ?? 0) + '°' : ''));
    }
  }
  return g.join('');
}

function row(parts, y, an, span) {
  const n = parts.length || 1;
  return parts.map((part, i) => {
    const cx = L + 45 + (i + 0.5) * (span / n);
    const inner = symbol(part, cx, y, an);
    return part.type === 'switch'
      ? `<g class="sch-hit" data-sch-switch="${esc(part.id)}" role="button" tabindex="0" aria-label="스위치 켜기/끄기">${inner}</g>`
      : inner;
  }).join('');
}

export function schematicSVG(c, an) {
  if (!c) return '';
  const out = [];
  out.push(`<svg viewBox="0 0 640 340" class="sch-svg" role="img" aria-label="표준 전기 기호 회로도">`);

  // 기본 루프
  out.push(`<rect x="${L}" y="${T}" width="${R - L}" height="${B - T}" fill="none" stroke="#101010" stroke-width="2.4"/>`);

  // 전원 — 건전지 또는 보드
  const battery = c.parts.find((p) => p.type === 'battery');
  const board = c.parts.find((p) => p.type === 'board');
  const boardSource = an?.source?.part?.type === 'board' ? an.source : null;
  if (battery && !boardSource) {
    const v = Number(battery.props?.voltage ?? 3);
    out.push(mask(L - 30, 158, 60, 60));
    out.push(`<path class="sch-wire" d="M${L} ${T}V172M${L} 214V${B}"/>`);
    out.push(`<path class="sch-sym" d="M${L - 21} 172H${L + 21}"/>`);
    out.push(`<path class="sch-sym" d="M${L - 10} 181H${L + 10}"/>`);
    out.push(`<path class="sch-sym" d="M${L - 21} 196H${L + 21}"/>`);
    out.push(`<path class="sch-sym" d="M${L - 10} 205H${L + 10}"/>`);
    out.push(`<path class="sch-wire" d="M${L} 181V196"/>`);
    out.push(`<text class="sch-plus" x="${L + 30}" y="177">＋</text>`);
    out.push(`<text class="sch-plus" x="${L + 30}" y="212">−</text>`);
    out.push(`<text class="sch-name" x="${L - 34}" y="176" text-anchor="end">건전지</text>`);
    out.push(`<text class="sch-val" x="${L - 34}" y="196" text-anchor="end">${v} V</text>`);
  } else {
    const label = boardSource ? an.source.label : (board ? (board.board === 'esp32' ? 'ESP32' : 'Arduino UNO') : '전원');
    const sub = boardSource ? '출력 ' + (an?.voltage ?? 5).toFixed(1) + ' V' : '';
    out.push(mask(L - 66, 132, 132, 80));
    out.push(`<path class="sch-wire" d="M${L} ${T}V136M${L} 208V${B}"/>`);
    out.push(`<rect class="sch-box" x="${L - 62}" y="136" width="124" height="72"/>`);
    out.push(`<text class="sch-name" x="${L}" y="166" text-anchor="middle">${esc(label)}</text>`);
    out.push(`<text class="sch-val" x="${L}" y="186" text-anchor="middle">${esc(sub)}</text>`);
    out.push(`<path class="sch-sym" d="M${R - 18} ${B + 14}h36M${R - 11} ${B + 23}h22M${R - 5} ${B + 32}h10"/>`);
    out.push(`<text class="sch-name" x="${R}" y="${B + 50}" text-anchor="middle">GND</text>`);
  }

  // 소자 — 전원에서 접지로 가는 길. 두 갈래(병렬)면 두 줄로.
  let branches = [];
  if (an?.closed && an.paths?.length) {
    branches = an.paths.slice(0, 2).map((p) => p.els.map((id) => partById(c, id)).filter(Boolean));
  }
  if (!branches.length) {
    const list = c.parts
      .filter((p) => ['switch', 'resistor', 'lamp', 'led', 'button', 'buzzer'].includes(p.type))
      .sort((a, b) => a.x - b.x);
    branches = [list];
  }
  const span = R - L - 90;
  const total = branches.reduce((n, b) => n + b.length, 0);
  const more = Math.max(0, total - 6);
  const b0 = branches[0].slice(0, 4);
  const b1 = branches[1] ? branches[1].slice(0, 2) : [];

  if (!b0.length) {
    out.push(`<text class="sch-empty" x="${(L + R) / 2}" y="${T + 60}" text-anchor="middle">아직 소자가 없어요</text>`);
  } else {
    out.push(row(b0, T, an, span));
  }
  if (b1.length) {
    out.push(`<path class="sch-wire" d="M${L} ${BRANCH_Y}H${R}"/>`);
    out.push(`<circle class="sch-dot" cx="${L}" cy="${BRANCH_Y}" r="3.6"/><circle class="sch-dot" cx="${R}" cy="${BRANCH_Y}" r="3.6"/>`);
    out.push(row(b1, BRANCH_Y, an, span));
    out.push(`<text class="sch-branch" x="${L + 6}" y="${BRANCH_Y - 12}">병렬 가지</text>`);
  }

  // 흐르는 방향·요약
  if (an?.closed) {
    const amps = (v) => { const m = (v || 0) * 1000; return m >= 1000 ? (v || 0).toFixed(2) + ' A' : m.toFixed(1) + ' mA'; };
    const cur = an.paths?.length > 1
      ? `전류 가지마다 ${mA(an.current)} · 전체 ${amps(an.totalI || an.current)}`
      : `전류 ${amps(an.totalI || an.current)}`;
    out.push(`<path class="sch-arrow" d="M${(L + R) / 2 - 8} ${B - 12}l16 0l-6 -6M${(L + R) / 2 + 8} ${B - 12}l-6 6"/>`);
    out.push(`<text class="sch-flow" x="${(L + R) / 2}" y="${B + 26}" text-anchor="middle">${cur} · 전압 ${(an.voltage || 0).toFixed(1)} V · 합성 저항 ${Math.round((an.vf > 0 ? an.totalR : an.Req) || 0)} Ω${more ? ` · 소자 ${more}개 더` : ''}</text>`);
  } else {
    out.push(`<text class="sch-flow off" x="${(L + R) / 2}" y="${B + 26}" text-anchor="middle">회로가 열려 있어요 · 전류 0 mA${more ? ` · 소자 ${more}개 더` : ''}</text>`);
  }

  out.push('</svg>');
  return out.join('');
}
