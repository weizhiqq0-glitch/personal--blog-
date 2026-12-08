/* Reused original approved sample dog geometry; tail root (80,198) remains attached. */
  let UID = 0;


  /* ================= 哮天犬 ================= */
  const PAL = {
    black: { base: '#232c3a', mid: '#2f3b4e', dark: '#151b26', rim: '#7c94b8', inner: '#8c5b58', iris: '#f4bd4b', gold: '#f1c35c', collar: '#c4492e', nose: '#0b0f15', mouth: '#5a1f2b', line: '#0b0f15' },
    white: { base: '#f4f0e7', mid: '#e5dfd0', dark: '#c8bfab', rim: '#ffffff', inner: '#efb7ae', iris: '#8fb1e8', gold: '#d6a13c', collar: '#c4492e', nose: '#4b4047', mouth: '#b4576a', line: '#8d8372' },
    sky: { base: '#0f1522', mid: '#18202f', dark: '#090d17', rim: '#6585b8', inner: '#2b2030', iris: '#ffd36e', gold: '#ffd36e', collar: '#7c2b1e', nose: '#04070c', mouth: '#3a1620', line: '#04070c' },
  };
  const POSES = {
    idle:  { hx: 0, hy: 0, hr: 0, ear: 0, eye: 'open', gx: 1, gy: 0, mouth: 0, tongue: 0, tail: 0, paw: 0 },
    pet:   { hx: 6, hy: 10, hr: 11, ear: -26, eye: 'happy', gx: 0, gy: 0, mouth: 10, tongue: 0, tail: 12, paw: 0, prop: 'hand' },
    feed:  { hx: 10, hy: 12, hr: 9, ear: -4, eye: 'open', gx: 2, gy: 3, mouth: 24, tongue: 0, tail: 14, paw: 0, prop: 'feed' },
    tease: { hx: 4, hy: -2, hr: -13, ear: 12, eye: 'wide', gx: 3, gy: -3, mouth: 16, tongue: 1, tail: -16, paw: -46, prop: 'toy' },
    wake:  { hx: 2, hy: 8, hr: 7, ear: -12, eye: 'half', gx: 0, gy: 1, mouth: 22, tongue: 0, tail: 4, paw: 0, prop: 'wake' },
    bite:  { hx: -4, hy: -6, hr: -16, ear: 6, eye: 'open', gx: 2, gy: -1, mouth: 32, tongue: 0, tail: 0, paw: 0 },
  };

  function dog(pose, o) {
    o = o || {};
    const kind = o.kind || 'black', P = PAL[kind], S = Object.assign({}, POSES[pose] || POSES.idle, o.S || {}), id = 'dg' + ++UID;
    const white = kind === 'white';
    const eyePath = {
      open: 'M5 -3 Q16 -13 29 -3 Q17 6 5 -3Z',
      wide: 'M4 -3 Q16 -16 30 -3 Q17 8 4 -3Z',
      half: 'M5 -3 Q17 -4 29 -3 Q17 3 5 -3Z',
    };
    const eyeOpen = S.eye === 'open' || S.eye === 'wide' || S.eye === 'half';
    const gx = S.gx || 0, gy = S.gy || 0;
    let eye = '';
    if (eyeOpen) {
      eye = `<path d="${eyePath[S.eye]}" fill="${P.iris}"/>
        <ellipse cx="${17 + gx}" cy="${-3 + gy}" rx="${S.eye === 'half' ? 3 : 3.2}" ry="${S.eye === 'half' ? 2 : 5.2}" fill="#0b0f15"/>
        <circle cx="${15.5 + gx}" cy="${-5.2 + gy}" r="1.5" fill="#fff"/>`;
    } else if (S.eye === 'happy') {
      eye = `<path d="M5 0 Q17 -12 29 0" fill="none" stroke="${P.gold}" stroke-width="3" stroke-linecap="round"/>`;
    } else {
      eye = `<path d="M5 -3 Q17 4 29 -3" fill="none" stroke="${P.gold}" stroke-width="3" stroke-linecap="round"/>`;
    }
    const mo = S.mouth || 0;
    const interior = mo > 14 ? `<path d="M18 19 L52 15 L48 ${22 + mo * 0.5} L20 ${28 + mo * 0.4}Z" fill="${P.mouth}"/>` : '';
    const tongue = S.tongue ? `<path d="M30 ${24 + mo * 0.3} Q42 ${36 + mo * 0.4} 36 ${42 + mo * 0.4} Q26 ${40 + mo * 0.4} 28 ${26 + mo * 0.3}Z" fill="#ff8fa3" transform="rotate(${mo} 18 20)"/>` : '';
    const smile = pose === 'pet' ? `<path d="M30 22 Q42 28 52 15" fill="none" stroke="${P.line}" stroke-width="2.2" stroke-linecap="round"/>` : '';
    const jaw = `<g transform="rotate(${mo} 18 20)">${tongue}<path d="M12 20 C26 28 44 27 50 20 C48 30 38 34 24 33 C16 32 12 27 12 20Z" fill="${P.mid}" stroke="${P.line}" stroke-width=".8" stroke-opacity=".5"/></g>`;
    const swirl = (c, op) => `<g fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" opacity="${op}">
        <path d="M66 190 q-10 -14 4 -22 q14 -6 18 8 q2 12 -10 12"/><path d="M96 168 q-6 -10 6 -14 q10 -2 12 8"/>
        <path d="M150 168 q-8 -12 4 -18 q12 -4 14 8 q0 10 -10 10"/></g>`;
    let props = '', fxFront = '', fxBack = '';
    if (S.prop === 'hand') {
      props = `<g transform="translate(${206 + (S.hdx || 0)} ${16 + (S.hdy || 0)}) rotate(${S.hrot || 0})">
        <path d="M-24 -26 L-6 -4 L14 -4 L2 -30Z" fill="#7d5a93" opacity=".9"/>
        <ellipse cx="2" cy="6" rx="19" ry="13" fill="#f3c9a8" stroke="#d9a07c" stroke-width="1.2"/>
        <ellipse cx="-12" cy="-4" rx="5" ry="9" fill="#f3c9a8" stroke="#d9a07c" stroke-width="1.2" transform="rotate(-14 -12 -4)"/>
        <ellipse cx="-3" cy="-8" rx="5" ry="10" fill="#f3c9a8" stroke="#d9a07c" stroke-width="1.2"/>
        <ellipse cx="7" cy="-7" rx="5" ry="10" fill="#f3c9a8" stroke="#d9a07c" stroke-width="1.2"/>
        <ellipse cx="16" cy="-2" rx="4.5" ry="8" fill="#f3c9a8" stroke="#d9a07c" stroke-width="1.2" transform="rotate(16 16 -2)"/></g>
        <g fill="none" stroke="${P.gold}" stroke-width="2" stroke-linecap="round" opacity=".8"><path d="M170 18 q14 -10 28 -4"/><path d="M176 28 q16 -8 34 0"/></g>`;
      fxFront = `<g fill="#ff7f9d" opacity="${S.heart == null ? 1 : S.heart}" transform="translate(0 ${-(S.heartY || 0)})"><path d="M222 74 q-7 -9 0 -12 q7 -3 0 12z" transform="translate(0 4) scale(1.2)"/><path d="M244 56 q-5 -7 0 -9 q5 -2 0 9z" transform="scale(1.1)" /></g>`;
    }
    if (S.prop === 'feed') {
      props = `<g transform="translate(206 200)"><ellipse cx="22" cy="22" rx="30" ry="6" fill="#000" opacity=".16"/>
        <path d="M-6 6 Q22 4 50 6 Q46 26 22 26 Q-2 26 -6 6Z" fill="#d9a65a" stroke="#8a5a28" stroke-width="2"/><ellipse cx="22" cy="6" rx="28" ry="5" fill="#b9833b"/>
        <g fill="${'#f1c35c'}"><circle cx="8" cy="3" r="3.2"/><circle cx="20" cy="1" r="3.2"/><circle cx="32" cy="3" r="3.2"/><circle cx="14" cy="-2" r="3"/><circle cx="26" cy="-3" r="3"/></g></g>
        <g opacity="${S.bo == null ? 1 : S.bo}" transform="translate(${S.bx == null ? 236 : S.bx} ${S.by == null ? 128 : S.by}) rotate(${S.br == null ? 24 : S.br}) scale(${S.bs == null ? 1 : S.bs})"><rect x="-13" y="-3.5" width="26" height="7" rx="3" fill="#f1e2bd" stroke="#a98a4a" stroke-width="1.3"/>
        <circle cx="-13" cy="-4" r="4.5" fill="#f1e2bd" stroke="#a98a4a" stroke-width="1.3"/><circle cx="-13" cy="4" r="4.5" fill="#f1e2bd" stroke="#a98a4a" stroke-width="1.3"/>
        <circle cx="13" cy="-4" r="4.5" fill="#f1e2bd" stroke="#a98a4a" stroke-width="1.3"/><circle cx="13" cy="4" r="4.5" fill="#f1e2bd" stroke="#a98a4a" stroke-width="1.3"/></g>`;
    }
    if (S.prop === 'toy') {
      props = `<g class="toy" transform="translate(${S.tx || 0} ${S.ty || 0})"><path d="M236 0 Q${232 - (S.tx || 0) * 0.3} 30 242 56" fill="none" stroke="#b9a37a" stroke-width="1.6"/>
        <g transform="translate(242 62)"><path d="M0 -12 L3 -3 L12 0 L3 3 L0 12 L-3 3 L-12 0 L-3 -3Z" fill="#ffd36e" stroke="#c98a2a" stroke-width="1.2"/>
        <path d="M-3 10 q-6 12 -12 14 M3 10 q6 14 12 16 M0 11 q0 14 0 18" fill="none" stroke="#e06a50" stroke-width="2.4" stroke-linecap="round"/></g></g>
        <g fill="${P.gold}" opacity=".9"><path d="M214 36 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z"/><path d="M252 84 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5z"/></g>`;
    }
    if (S.prop === 'wake') {
      fxFront = `<g fill="none" stroke="${P.gold}" stroke-width="2.2" stroke-linecap="round" opacity=".85"><path d="M214 40 h10 l-10 12 h10"/><path d="M232 22 h8 l-8 10 h8" opacity=".6"/></g>
        <g fill="${P.gold}"><path d="M176 34 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6z"/></g>`;
    }
    const bodyFill = `url(#${id}b)`;
    const tail = `<g class="dog-tail" transform="rotate(${S.tail} 80 198)">
      <path d="M80 206 C26 216 2 188 12 150 C16 134 30 122 42 128 C33 141 36 152 47 159 C41 150 45 138 54 135 C52 152 60 178 80 192Z" fill="${bodyFill}" stroke="${P.rim}" stroke-opacity=".35" stroke-width="1.5"/>
      <path d="M22 146 q8 -14 20 -12" fill="none" stroke="${P.rim}" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/></g>`;
    const earIn = P.inner;
    const earB = `<g transform="rotate(${S.ear * 0.8} 8 -20) translate(0 -20) scale(1.12 .7) translate(0 20)"><path d="M0 -20 C-2 -44 0 -64 6 -80 C16 -64 26 -46 28 -28Z" fill="${P.dark}" stroke="${P.rim}" stroke-opacity=".4" stroke-width="1.2"/><path d="M6 -32 C6 -48 8 -58 10 -64 C14 -54 18 -44 18 -34Z" fill="${earIn}" opacity=".5"/></g>`;
    const earF = `<g transform="rotate(${S.ear} -14 -16) translate(0 -16) scale(1.1 .72) translate(0 16)"><path d="M-28 -12 C-38 -38 -42 -62 -40 -82 C-26 -66 -10 -46 -2 -24Z" fill="${bodyFill}" stroke="${P.rim}" stroke-opacity=".6" stroke-width="1.5"/><path d="M-26 -24 C-32 -42 -34 -56 -34 -66 C-26 -56 -16 -44 -10 -30Z" fill="${earIn}" opacity=".85"/><path d="M-37 -66 C-32 -50 -22 -38 -10 -26" fill="none" stroke="${P.rim}" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round"/></g>`;
    const head = `<g class="dog-head" transform="translate(${180 + S.hx} ${68 + S.hy}) rotate(${S.hr} 4 40) scale(1.12)">
      <path d="M-20 14 C-22 40 -18 62 -12 84 L26 84 C30 60 28 36 24 14Z" fill="${bodyFill}"/>
      <path d="M-14 38 C-30 54 -24 74 -10 80 C-2 86 10 86 18 78 C30 68 28 52 24 38Z" fill="${P.mid}" stroke="${P.rim}" stroke-opacity=".4" stroke-width="1"/><path d="M-8 52 q4 8 0 16 M2 56 q4 8 0 18 M12 54 q4 8 0 16" fill="none" stroke="${P.rim}" stroke-opacity=".3" stroke-width="1.2" stroke-linecap="round"/>
      ${earB}
      <ellipse cx="0" cy="0" rx="28" ry="26" fill="${bodyFill}" stroke="${P.rim}" stroke-opacity=".55" stroke-width="1.5"/>
      ${earF}
      <path d="M-16 14 L-34 26 L-18 24 L-26 40 L-4 28Z" fill="${P.mid}" stroke="${P.rim}" stroke-opacity=".35" stroke-width="1"/>
      ${interior}
      <path d="M8 -5 C24 -10 46 -5 57 8 C59 18 52 22 42 22 L12 23Z" fill="${bodyFill}" stroke="${P.rim}" stroke-opacity=".5" stroke-width="1.3"/>
      <path d="M12 -2 C26 -7 44 -3 54 6" fill="none" stroke="${P.rim}" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>
      ${jaw}${smile}
      <ellipse cx="55" cy="7" rx="5.8" ry="4.8" fill="${P.nose}"/><ellipse cx="53.4" cy="5.2" rx="1.9" ry="1.1" fill="#fff" opacity=".6"/>
      <path d="M-1 -30 L3.5 -20 L-1 -10 L-5.5 -20Z" fill="${P.gold}"/><path d="M-1 -26 L1 -20 L-1 -14 L-3 -20Z" fill="#fff6d2" opacity=".85"/>
      <circle cx="14" cy="-12.5" r="2.2" fill="${P.gold}"/><circle cx="24" cy="-10.5" r="1.7" fill="${P.gold}"/>
      <path d="M3 -8 Q16 -17 31 -8" fill="none" stroke="${P.dark}" stroke-opacity=".7" stroke-width="2.4" stroke-linecap="round"/>
      ${eye}
      <path d="M-20 30 Q4 48 30 32" fill="none" stroke="${P.collar}" stroke-width="7" stroke-linecap="round"/>
      <path d="M4 38 L7 45 L14 47 L7 49 L4 56 L1 49 L-6 47 L1 45Z" fill="${P.gold}" stroke="#9a6a1c" stroke-width=".8"/>
    </g>`;
    const leg = (x, fill, op) => `<path d="M${x} 146 L${x + 24} 146 L${x + 25} 212 C${x + 34} 214 ${x + 38} 221 ${x + 34} 227 L${x - 6} 227 C${x - 8} 220 ${x - 2} 214 ${x + 2} 213Z" fill="${fill}" opacity="${op}" stroke="${P.rim}" stroke-opacity=".4" stroke-width="1.3"/>`;
    const body = `
      ${tail}
      ${leg(168, P.dark, 1)}
      <path class="dog-body-shape" d="M60 180 C58 150 84 120 118 114 C142 110 162 116 174 132 C184 150 182 180 178 204 L178 226 L66 226 C62 214 60 198 60 180Z" fill="${bodyFill}"/>
      <path class="dog-body-shape" d="M60 180 C58 150 84 120 118 114 C142 110 162 116 174 132" fill="none" stroke="${P.rim}" stroke-opacity=".65" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M142 114 C146 96 158 82 174 76 L206 82 C210 104 204 128 200 156 L196 200 L178 204Z" fill="${bodyFill}"/>
      <ellipse cx="96" cy="186" rx="34" ry="38" fill="${P.mid}" opacity=".5"/>
      <path d="M66 162 C72 146 90 140 108 146" fill="none" stroke="${P.rim}" stroke-opacity=".35" stroke-width="1.6"/>
      <path d="M96 208 C112 200 132 196 150 200" fill="none" stroke="${P.dark}" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>
      <path d="M78 226 C76 214 98 208 124 212 C132 216 132 226 122 227Z" fill="${bodyFill}" stroke="${P.rim}" stroke-opacity=".4" stroke-width="1.3"/>
      ${swirl(P.gold, white ? 0.7 : 0.55)}
      <g class="dog-paw" transform="rotate(${S.paw} 200 150)">${leg(188, bodyFill, 1)}
        <path d="M196 215 q3 4 7 0 M206 215 q3 4 7 0" fill="none" stroke="${P.line}" stroke-opacity=".5" stroke-width="1.4"/></g>`;

    const ground = o.ground === false ? '' : `<ellipse cx="130" cy="228" rx="104" ry="7" fill="#000" opacity="${white ? 0.1 : 0.2}"/>`;
    return `<svg class="art-dog" data-pose="${pose}" data-kind="${kind}" viewBox="-58 -50 338 294" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${white ? '白色' : '黑色'}哮天犬 · ${pose}">
      <defs><linearGradient id="${id}b" x1="0" y1="0" x2="0.15" y2="1"><stop offset="0" stop-color="${P.mid}"/><stop offset=".55" stop-color="${P.base}"/><stop offset="1" stop-color="${P.dark}"/></linearGradient></defs>
      ${ground}${fxBack}${body}${head}${props}${fxFront}</svg>`;
  }

  /* 白犬沉睡（蜷卧，面向右） */
  function sleepDog(o) {
    o = o || {}; const w = Math.max(0, Math.min(1, o.wake || 0));
    const P = PAL[o.kind || 'white'], id = 'sd' + ++UID, bf = `url(#${id}b)`;
    return `<svg class="art-dog" data-pose="sleep" data-kind="white" viewBox="-58 -50 338 294" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="沉睡的白色哮天犬">
      <defs><linearGradient id="${id}b" x1="0" y1="0" x2="0.1" y2="1"><stop offset="0" stop-color="${P.rim}"/><stop offset=".3" stop-color="${P.base}"/><stop offset="1" stop-color="${P.dark}"/></linearGradient></defs>
      <ellipse cx="130" cy="229" rx="112" ry="7" fill="#000" opacity=".24"/>
      <g class="dog-breath" style="transform-origin:120px 226px">
        <path class="dog-body-shape" d="M30 226 C8 196 26 146 74 130 C124 116 190 130 214 172 C224 194 218 226 190 227 L46 227Z" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5" stroke-width="1.5"/>
        <path d="M34 176 C52 146 96 128 142 132" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="2.6" stroke-linecap="round"/>
        <ellipse cx="84" cy="190" rx="40" ry="32" fill="${P.mid}" opacity=".55"/>
        <path d="M56 196 C60 176 84 166 106 174" fill="none" stroke="${P.dark}" stroke-opacity=".35" stroke-width="1.8" stroke-linecap="round"/>
        <g fill="none" stroke="${P.gold}" stroke-width="2" stroke-linecap="round" opacity=".65"><path d="M66 184 q-8 -12 4 -18 q12 -4 14 8 q0 10 -10 10"/><path d="M112 168 q-6 -10 6 -12 q10 0 10 9"/></g>
      </g>
      <g class="dog-tail" style="transform-origin:34px 200px"><path d="M32 192 C14 224 66 242 128 240 C172 238 204 234 216 224 C194 222 150 222 112 214 C74 206 48 194 32 192Z" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5" stroke-width="1.4"/><path d="M36 200 C60 222 120 228 200 226" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.2" stroke-linecap="round"/><path d="M48 214 q10 6 20 6 M80 226 q12 4 22 2" fill="none" stroke="${P.dark}" stroke-opacity=".3" stroke-width="1.6" stroke-linecap="round"/></g>
      <g class="dog-head" transform="translate(${190 - 4 * w} ${176 - 22 * w}) rotate(${9 - 22 * w})">
        <path d="M-12 -12 C-30 -18 -48 -6 -46 14 C-44 28 -30 30 -20 20 C-14 12 -12 0 -12 -12Z" fill="${P.mid}" stroke="${P.dark}" stroke-opacity=".5" stroke-width="1.2"/>
        <ellipse cx="0" cy="0" rx="28" ry="24" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5" stroke-width="1.4"/>
        <path d="M-6 -18 C-24 -26 -42 -14 -42 6 C-42 20 -28 22 -18 12 C-10 4 -6 -6 -6 -18Z" fill="${P.base}" stroke="${P.dark}" stroke-opacity=".6" stroke-width="1.3"/><path d="M-10 -10 C-22 -14 -32 -6 -32 6" fill="none" stroke="${P.inner}" stroke-width="3.5" stroke-linecap="round" opacity=".8"/>
        <path d="M10 4 C28 0 46 6 52 15 C52 23 45 27 37 27 L13 27Z" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5" stroke-width="1.3"/>
        <ellipse cx="51" cy="13" rx="5" ry="4.3" fill="${P.nose}"/>
        ${w < 0.35 ? `<path d="M6 2 Q16 9 27 2" fill="none" stroke="${P.line}" stroke-width="2.6" stroke-linecap="round"/><path d="M8 5 l-3 3 M14 7 l-1 4 M21 7 l1 4" stroke="${P.line}" stroke-width="1.3" stroke-linecap="round"/>` : `<path d="M6 2 Q16 ${-5 - 4 * w} 27 2 Q16 ${4 - 2 * w} 6 2Z" fill="${P.iris}"/><ellipse cx="16" cy="1" rx="2.6" ry="${1.2 + 2 * w}" fill="#0b0f15"/>`}${w > 0.5 ? `<path d="M14 27 Q34 ${34 + 10 * w} 46 25 Q34 ${30 + 4 * w} 14 27Z" fill="${P.mouth}"/>` : ""}
        <path d="M-1 -23 L3 -15 L-1 -7 L-5 -15Z" fill="${P.gold}" opacity="${(0.6 + 0.4 * w).toFixed(2)}" class="third-eye"/>
        <path d="M-20 18 Q8 38 32 20" fill="none" stroke="${P.collar}" stroke-width="6.5" stroke-linecap="round"/>
        <path d="M7 28 L9.5 33 L15 35 L9.5 37 L7 42 L4.5 37 L-1 35 L4.5 33Z" fill="${P.gold}"/>
      </g>
      <ellipse cx="208" cy="219" rx="17" ry="7" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5"/><ellipse cx="178" cy="223" rx="15" ry="6" fill="${bf}" stroke="${P.dark}" stroke-opacity=".5"/>
      <g class="zzz" style="opacity:${(1 - 0.85 * w).toFixed(2)}" fill="none" stroke="${o.zColor || '#a9b6d8'}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M214 128 h11 l-11 13 h11"/><path d="M234 100 h8 l-8 10 h8" opacity=".7"/><path d="M248 80 h6 l-6 8 h6" opacity=".45"/></g>
    </svg>`;
  }

  /* ================= 樱花树 ================= */
  function sakuraDefs() {
    return `<symbol id="sk-flower" viewBox="-12 -12 24 24">
        <g fill="currentColor"><path id="sk-p" d="M0 -1 C-5 -4 -6.5 -9 -3.2 -11 C-1.6 -11.6 -0.8 -10.6 0 -9.4 C0.8 -10.6 1.6 -11.6 3.2 -11 C6.5 -9 5 -4 0 -1Z"/>
        <use href="#sk-p" transform="rotate(72)"/><use href="#sk-p" transform="rotate(144)"/><use href="#sk-p" transform="rotate(216)"/><use href="#sk-p" transform="rotate(288)"/></g>
        <circle r="3.2" fill="#e0587f" opacity=".45"/><circle r="1.2" fill="#fff3b0"/>
        <g stroke="#d9567c" stroke-width=".5" opacity=".7"><path d="M0 0 L0 -6 M0 0 L5.7 -1.9 M0 0 L3.5 4.9 M0 0 L-3.5 4.9 M0 0 L-5.7 -1.9"/></g></symbol>
      <symbol id="sk-petal" viewBox="-6 -8 12 16"><path d="M0 7 C-5 3 -6 -4 -2.5 -7 C-1.2 -7.6 -.4 -6.8 0 -5.8 C.4 -6.8 1.2 -7.6 2.5 -7 C6 -4 5 3 0 7Z" fill="currentColor"/><path d="M0 6 L0 -3" stroke="#e0587f" stroke-width=".5" opacity=".5"/></symbol>
      <symbol id="sk-bud" viewBox="-5 -7 10 14"><path d="M0 6 C-4 3 -4.5 -3 0 -6.5 C4.5 -3 4 3 0 6Z" fill="currentColor"/><path d="M0 5 C-1 1 -1 -2 0 -5" stroke="#fff" stroke-opacity=".5" fill="none" stroke-width=".8"/></symbol>`;
  }


export {dog,sleepDog,sakuraDefs};

  function blackHole() {
    const id = 'bh' + ++UID, S = 1000, c = 500, RX = 470, RY = 96;
    // 粒子轨道：每条一段短划线（round cap 近似光点），沿椭圆流动；速度内快外慢
    const orbs = [[215, 5, 26, 9, .85], [245, 4.5, 30, 12, .7], [285, 4, 34, 15, .8], [330, 4, 38, 19, .6], [380, 3.5, 40, 24, .55], [430, 3, 44, 30, .45]]
      .map(([rx, w, gap, dur, op], i) => `<ellipse class="hole-flow" cx="0" cy="0" rx="${rx}" ry="${(rx * RY / RX).toFixed(1)}" fill="none" stroke="#ffe9c0" stroke-opacity="${op}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="0.1 ${gap}" style="--d:${dur}s;animation-direction:${i % 2 ? 'normal' : 'normal'}"/>`).join('');
    const disc = (half) => `<g transform="translate(${c} ${c}) rotate(-9)"><g clip-path="url(#${id}${half})">
      <ellipse cx="0" cy="0" rx="${RX}" ry="${RY}" fill="url(#${id}r)" mask="url(#${id}m)"/><g mask="url(#${id}m)">${orbs}</g></g></g>`;
    return `<svg class="art-hole" viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <radialGradient id="${id}g"><stop offset=".18" stop-color="#ffb35c" stop-opacity="0"/><stop offset=".36" stop-color="#ff8a3d" stop-opacity=".2"/><stop offset=".62" stop-color="#7a4cff" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
        <radialGradient id="${id}r"><stop offset=".385" stop-color="#fff7de" stop-opacity="0"/><stop offset=".41" stop-color="#fff2cf"/><stop offset=".47" stop-color="#ffd58a"/><stop offset=".58" stop-color="#ff9a45"/><stop offset=".74" stop-color="#c2552b" stop-opacity=".78"/><stop offset=".88" stop-color="#5e2418" stop-opacity=".38"/><stop offset="1" stop-color="#2a0f0a" stop-opacity="0"/></radialGradient>
        <linearGradient id="${id}d" x1="0" x2="1"><stop offset="0" stop-color="#fff"/><stop offset=".42" stop-color="#fff" stop-opacity=".78"/><stop offset=".62" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></linearGradient>
        <mask id="${id}m" maskUnits="userSpaceOnUse" x="-500" y="-120" width="1000" height="240"><rect x="-500" y="-120" width="1000" height="240" fill="url(#${id}d)"/></mask>
        <clipPath id="${id}t"><rect x="-500" y="-120" width="1000" height="120"/></clipPath>
        <clipPath id="${id}f"><rect x="-500" y="0" width="1000" height="120"/></clipPath>
        <linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff4d0"/><stop offset=".5" stop-color="#ffb35c"/><stop offset="1" stop-color="#c8582a"/></linearGradient>
        <filter id="${id}b" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.2"/></filter>
        <radialGradient id="${id}e"><stop offset=".8" stop-color="#000"/><stop offset=".9" stop-color="#ffd9a0" stop-opacity=".6"/><stop offset="1" stop-color="#ff7a30" stop-opacity="0"/></radialGradient>
      </defs>
      <circle cx="${c}" cy="${c}" r="${c}" fill="url(#${id}g)"/>
      <g class="hole-disc-back">${disc('t')}</g>
      <path class="hole-lens-top" fill-rule="evenodd" filter="url(#${id}b)" fill="url(#${id}a)" opacity=".78" d="M${c - 180} ${c - 10}a180 180 0 1 0 360 0a180 180 0 1 0 -360 0ZM${c - 162} ${c + 10}a162 162 0 1 0 324 0a162 162 0 1 0 -324 0Z"/>
      <circle class="hole-shadow" cx="${c}" cy="${c}" r="172" fill="url(#${id}e)"/>
      <circle cx="${c}" cy="${c}" r="150" fill="#000"/>
      <circle class="hole-ring" cx="${c}" cy="${c}" r="152" fill="none" stroke="#ffe3a8" stroke-width="2.2" opacity=".8"/>
      <g class="hole-disc-front">${disc('f')}</g>
    </svg>`;
  }


export {blackHole};
