export function SakuraEdges() {
  return <div className="sakura-edges" aria-hidden="true">{['left','right'].map(side =>
    <svg className={'sakura-tree sakura-' + side} key={side} viewBox="0 0 170 440">
      <path className="sakura-branch" d="M-8 430Q12 260 40 80M12 310Q66 247 140 234M26 208Q76 148 156 139M37 113Q75 70 132 42M68 270L91 218M85 165L111 104"/>
      {[ [40,80],[85,166],[137,233],[60,263],[128,43],[153,139],[106,108],[24,212] ].map(([x,y]) =>
        <g key={x+','+y} transform={'translate('+x+' '+y+')'} className="sakura-flower">{[0,72,144,216,288].map(angle =>
          <ellipse key={angle} cx="0" cy="-5" rx="4" ry="6" transform={'rotate('+angle+')'}/>) }<circle r="2"/></g>)}
    </svg>)}</div>;
}
