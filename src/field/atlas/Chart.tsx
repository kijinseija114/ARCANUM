// Reuse the engraving blocks at different scales. Anchors are at ground level.
type Place = [x: number, y: number, scale?: number, width?: number]

function impressions(block: string, places: Place[], color?: string) {
  return <g color={color}>
    {places.map(([x, y, scale = 1, width = scale]) => (
      <use key={x + '/' + y} href={'#chart-' + block} transform={`translate(${x} ${y}) scale(${width} ${scale})`}/>
    ))}
  </g>
}

const coast = `M70 118Q80 113 75 103L88 101Q110 94 102 82L91 78L99 69L96 63L127 61
  Q135 60 138 51L156 53L171 41L188 47L190 56Q206 63 223 54L246 58L252 67L274 66
  Q289 70 286 78L273 83Q277 95 315 91L316 84L331 76L329 65L348 62L342 54
  L366 45L375 33L406 40L418 30L443 34L461 26L467 31L461 42L491 49
  Q511 47 524 34L543 38L564 24L588 37L576 40L577 48L598 52L589 64L565 65L559 76
  Q572 84 583 81L597 89Q614 97 622 91L634 83L654 81L668 66L690 64L699 52
  L713 58L714 65L736 68L756 62L772 49L796 59L786 69Q799 80 817 77L812 88
  L829 94L833 103L845 110L833 116L839 124L821 130Q810 145 833 151L826 160L847 165
  L854 177L844 177L843 189L826 201L816 199Q803 214 780 216Q772 230 797 234L801 244
  L830 246L847 256L846 265L860 268L857 285L869 303L850 307L848 317L825 319L839 333
  Q828 346 801 346L794 357L782 359Q761 371 779 378L809 379L805 389L827 392
  L843 409L840 417L859 425L851 438L857 449L849 461L861 465L854 483L831 484
  L831 496L820 500L829 511L816 519L795 516L781 532L766 527L746 542L732 532
  Q705 534 700 518L686 515L676 501L648 499L634 486L653 479L659 463L643 450
  Q629 453 625 465L613 464L591 487L571 489L559 501L566 513L551 520L558 531
  L536 541L500 541L485 559L469 557L448 573L433 559L412 557L408 545L383 545L368 536
  L358 544L344 536L357 523Q378 515 357 503L347 492Q325 491 325 478Q305 463 300 482
  L285 496Q280 509 298 510L311 521L300 539L277 538L260 558L241 551L207 566
  L191 554L180 559L156 542L131 541L142 530L128 518L101 515L96 504L82 496
  L95 481L89 468L111 466Q138 447 116 436L123 425L154 423L175 407L196 401
  Q197 390 181 389L155 393L140 385L116 388L106 380L77 378L76 365L56 363
  L47 340L54 327L33 314L46 305L33 293L54 273L52 264L67 251L87 250L90 237L109 235
  Q121 220 149 220Q170 214 160 204L131 202L109 182L90 181L98 165L80 155
  Q83 141 67 138L75 128Z`

const islands = `M39 125L29 112L45 97L60 100L55 115Z M54 150L50 141L57 138L64 146Z
  M215 25L233 20L248 30L223 34Z M264 48L267 38L281 36L296 50L285 54Z
  M610 52L621 37L649 42L636 55L625 60Z M644 64L653 56L659 61L652 68Z
  M856 98L850 85L864 79L877 91L867 101Z M821 221L836 209L851 220L837 227Z
  M878 358L869 344L886 340L892 353Z M852 371L861 360L868 373L857 379Z
  M800 549L828 542L835 553L814 560Z M684 543L699 538L706 548L694 553Z
  M575 537L595 514L619 513L636 527L612 534L607 545L585 552Z M560 561L566 552L579 555L570 565Z
  M335 562L322 555L320 546L338 548L349 560Z M311 502L302 495L310 487L324 495Z
  M62 480L56 469L75 459L78 470Z M42 429L37 413L58 396L82 403L74 418L59 426Z
  M32 250L21 238L27 223L40 230L45 244Z M59 216L70 209L79 219L62 225Z`

const inks = <defs>
  <radialGradient id="chart-sea" r=".67">
    <stop stopColor="#60bfac"/><stop offset=".65" stopColor="#287d84"/><stop offset="1" stopColor="#12394f"/>
  </radialGradient>
  <linearGradient id="chart-earth" x2=".36" y2="1">
    <stop stopColor="#78a49b"/><stop offset=".45" stopColor="#a9bf79"/>
    <stop offset=".72" stopColor="#c4c57b"/><stop offset="1" stopColor="#6ea282"/>
  </linearGradient>
  <linearGradient id="chart-water" x2=".3" y2="1">
    <stop stopColor="#348f98"/><stop offset=".53" stopColor="#6bcebe"/><stop offset="1" stopColor="#309292"/>
  </linearGradient>
  <linearGradient id="chart-sand" x2=".25" y2="1">
    <stop stopColor="#d79e60"/><stop offset=".45" stopColor="#f4d88a"/><stop offset="1" stopColor="#d38a51"/>
  </linearGradient>
  <linearGradient id="chart-dune-wash" x2=".06" y2="1">
    <stop stopColor="#fff1ad"/><stop offset="1" stopColor="#edb967"/>
  </linearGradient>
  <linearGradient id="chart-ice" x2=".35" y2="1">
    <stop stopColor="#fffdeb"/><stop offset=".52" stopColor="#c6e6df"/><stop offset="1" stopColor="#6eaab2"/>
  </linearGradient>
  <linearGradient id="chart-moor" x2=".65" y2="1">
    <stop stopColor="#b5b0cc"/><stop offset="1" stopColor="#75789e"/>
  </linearGradient>
  <linearGradient id="chart-hill" x2=".16" y2="1">
    <stop stopColor="#e0db85"/><stop offset="1" stopColor="#93bb73"/>
  </linearGradient>
  <linearGradient id="chart-gilt" x2=".12" y2="1">
    <stop stopColor="#b96635"/><stop offset=".4" stopColor="#efad48"/>
    <stop offset=".8" stopColor="#ffe484"/><stop offset="1" stopColor="#cc7739"/>
  </linearGradient>
  <pattern id="chart-waves" width="137" height="73" patternUnits="userSpaceOnUse" fill="none" stroke="#acdfcd" strokeWidth=".85">
    <path opacity=".64" d="M6 14q7 2 11-2q4 4 13 1m-16 4h8M77 48q5 2 12-3q4 4 10 2q6 4 13 1m-24 4h13M18 55h14"/>
    <path opacity=".37" d="M67 8q11-3 20 0t27-1M40 29h21m4 0h5m29-8h11M3 39q10 5 18 0m15 24q9 3 16-2q4 3 12 1M117 58h14"/>
  </pattern>
  <pattern id="chart-hatch" width="3.3" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(27)">
    <path stroke="#283b4c" strokeWidth=".8" d="M1 0V5"/>
  </pattern>
  <pattern id="chart-turf" width="73" height="49" patternUnits="userSpaceOnUse">
    <path d="M3 14l4 2-1-4 3 3 3-2m34 12 3 2 1-4 1 4 4-2M24 42l3 2 2-3M63 7l3 1 1-2" stroke="#34584a" strokeWidth=".84" fill="none"/>
    <path d="M24 12h8m-6 4h10M57 40h9M9 32h5" stroke="#fff1ab" fill="none"/>
  </pattern>
  <path id="chart-shore" d={coast + ' ' + islands}/>
  <clipPath id="chart-main"><path d={coast}/></clipPath>
</defs>

const ocean = <g>
  <path fill="url(#chart-sea)" d="M0 0H900V600H0Z"/>
  <use href="#chart-shore" fill="none" stroke="#78d6bd" strokeWidth="50" opacity=".12"/>
  <path fill="url(#chart-waves)" d="M0 0H900V600H0Z"/>
  <g fill="none">
    <use href="#chart-shore" stroke="#93d6be" strokeWidth="29" opacity=".24"/>
    <use href="#chart-shore" stroke="#28747e" strokeWidth="27" opacity=".76"/>
    <use href="#chart-shore" stroke="#98d5bc" strokeWidth="18" opacity=".66"/>
    <use href="#chart-shore" stroke="#409f9b" strokeWidth="16"/>
    <use href="#chart-shore" stroke="#c9edc9" strokeWidth="10" opacity=".8"/>
    <use href="#chart-shore" stroke="#74c0ae" strokeWidth="8"/>
  </g>
  <use href="#chart-shore" y="3" fill="#856249" stroke="#223e43" strokeWidth="2"/>
  <use href="#chart-shore" fill="url(#chart-earth)" stroke="#fce4ad" strokeWidth="4"/>
  <use href="#chart-shore" fill="none" stroke="#5d5b40" strokeWidth="1.25"/>
</g>

const terrain = <g clipPath="url(#chart-main)">
  {/* Windward slopes and the high plateaus */}
  <path fill="#528c76" d="M65 164L78 28L369 22L690 59L643 156Q569 170 510 149L353 177Q346 215 280 214Q207 196 195 214L143 204Z"/>
  <path fill="#878598" d="M46 174L100 34L244 30L275 102Q236 98 253 120L222 136Q249 169 213 178Q171 168 138 193Z"/>
  <path fill="url(#chart-moor)" d="M68 132L98 36L236 23L267 67Q258 87 221 103Q258 126 187 138L208 165L153 178L117 168L116 148Z"/>
  <path fill="#679297" d="M308 98L306 9H630L558 112L507 127L502 148L467 159L456 172L410 151L390 166L359 148L323 160L332 129Z"/>
  <path fill="url(#chart-ice)" d="M310 80L327 12H616L558 93L533 86L541 105L497 113L507 122L464 131L447 151L395 134L377 146L374 129L340 140L350 114L309 108L334 102Z"/>
  <path fill="#acc29d" d="M562 118L620 60L793 38L868 103L858 190L808 187L777 214L734 221L638 187L601 182Z"/>
  <path fill="#ded7a1" d="M642 91L705 43L826 52L854 146L822 176L765 166Q730 190 700 176L651 182L666 150L634 147Z"/>
  <path fill="#739e70" d="M231 172Q278 142 347 192Q396 204 431 169Q512 134 583 154Q610 197 674 190Q724 192 763 225L786 268L620 296Q568 307 549 359L530 377L415 361Q341 382 313 428L262 403L207 329Z"/>
  <path fill="url(#chart-hill)" d="M230 226Q270 188 311 214Q372 230 428 188Q443 179 487 180Q442 219 469 226Q521 217 563 247L528 302Q465 331 490 350Q449 350 390 375L370 389Q332 379 306 404L238 385Z"/>
  <path fill="#84ae71" d="M206 269Q306 217 371 269Q419 249 480 266Q553 273 572 317L597 365L559 387L455 368Q420 390 371 373Q339 335 263 357Z"/>
  <path fill="url(#chart-hill)" d="M240 286Q304 256 355 281Q435 241 521 302L474 307Q496 324 557 327Q488 331 454 358Q362 331 285 388Z"/>
  <path fill="#d8df8b" d="M302 253Q404 256 448 220Q420 268 353 261ZM343 322Q409 276 458 290Q401 292 343 322ZM326 347Q375 302 440 324Q394 315 326 347Z"/>
  <path fill="#629674" d="M576 270Q632 179 716 216Q774 225 812 221L868 360L783 395Q719 386 680 360Q629 338 577 355L539 335Z"/>
  <path fill="url(#chart-hill)" d="M536 297Q569 254 668 250Q745 216 809 249L866 259L834 312Q821 312 800 353L729 352Q691 337 641 346L541 324Z"/>
  <path fill="#e5cf87" d="M608 307Q702 247 780 272L806 287Q791 297 808 306Q772 327 766 343L695 349L656 325L618 326Z"/>
  <path fill="#679779" d="M138 436L196 372L249 362L312 372Q404 410 490 362L562 346Q661 310 706 383L617 496L486 555L354 521L282 419Z"/>
  <path fill="#a7bc82" d="M329 481Q323 430 377 426Q408 381 456 399Q478 361 554 379L584 448L563 500L510 558L409 575L368 522Z"/>
  <path fill="#d6c195" d="M358 489Q356 454 392 448Q422 410 483 432L507 472L499 509L455 540L409 528Z"/>
  <path fill="#b8b563" d="M58 484Q148 437 166 391L230 363Q313 381 322 419L359 425L304 452L271 569H109Z"/>
  <path fill="#e7c36b" d="M88 456L169 437L214 383L279 394L306 422L259 485L295 538L216 571L163 538L114 521Z"/>
  <path fill="#887f8b" d="M651 475L619 432L638 405Q680 392 678 359Q710 374 715 361L830 362L873 424L876 498L795 552L711 543Z"/>
  <path fill="url(#chart-moor)" d="M654 448L682 426L682 396L725 402L762 381L794 397L814 430L852 470L817 499L756 478L745 510L680 495Z"/>
  <path fill="#626679" d="M647 475L672 462L688 464L693 449L728 442L725 432L786 414L838 442L852 459L824 456L811 478L748 481L723 498L672 492Z"/>
  <path fill="url(#chart-turf)" opacity=".48" d="M0 0H900V600H0Z"/>
  {/* Sand carried east to the foothills */}
  <path fill="#c39457" d="M25 284L134 207L190 211Q223 236 254 234Q288 260 274 301Q227 333 278 356Q219 364 214 400L128 405L18 358Z"/>
  <path fill="url(#chart-sand)" d="M21 299L125 222L162 219Q218 228 208 257Q286 254 216 282L253 282Q221 310 249 339Q193 348 205 383L99 403L20 355Z"/>
  <path fill="#d6944e" d="M33 306Q108 262 156 277Q173 289 235 286Q179 304 127 284Q101 283 33 306ZM73 369Q102 328 185 328Q154 339 144 357Q128 377 73 369Z"/>
  <path fill="#fff0a6" d="M67 291Q128 259 174 285Q129 270 67 291ZM101 351Q141 321 215 326Q133 333 101 351Z"/>
</g>

const waterways: [number, string][] = [
  [4, 'M361 93Q374 131 328 133C298 133 313 155 277 161Q229 174 250 209Q270 235 299 235Q331 236 321 251Q307 270 328 276'],
  [3, 'M228 120C272 114 244 147 278 161M194 326Q254 301 233 285Q222 277 265 268Q283 270 295 268'],
  [6, 'M442 91C471 118 428 132 460 143S529 154 504 177Q473 199 527 216L534 238'],
  [4, 'M700 125Q693 161 633 160Q602 164 617 188Q626 204 591 208Q560 211 547 238'],
  [6, 'M330 270C258 260 283 293 308 307S332 338 287 341S223 392 181 395'],
  [4, 'M384 425C334 425 344 400 314 400S275 447 316 475M632 287Q604 318 624 334Q629 339 641 353'],
  [9, 'M552 252C609 264 509 301 553 324Q574 335 602 336C643 337 635 376 683 376S737 354 780 371'],
  [6, 'M553 324Q528 332 525 350Q522 370 546 392C573 418 503 427 521 453Q544 477 519 497T475 555'],
  [3, 'M438 381Q436 402 474 403Q510 404 520 430M385 445Q367 470 386 484Q404 499 384 510Q367 519 345 514'],
]

const banks = [[3.8, '#526d5b'], [2.3, '#f2dda0'], [0, '#37878d'], [-1.8, '#66beb5']] as const
const rivers = <g clipPath="url(#chart-main)">
  <g fill="none">
    {banks.map(([extra, stroke]) =>
      <g key={stroke} stroke={stroke}>
        {waterways.map(([width, d]) => <path key={d} d={d} strokeWidth={width + extra}/>)}
      </g>)}
  </g>
  <g fill="url(#chart-water)" stroke="#416460" strokeWidth="1.3">
    <path d="M508 208Q523 211 537 201L550 206L570 197L577 209L561 222Q565 232 596 228L582 241L574 239L582 250L569 254Q550 248 540 261L510 256L482 274L484 260L498 250L491 242L475 236L483 224L502 223Z"/>
    <path d="M284 266Q310 271 313 258L349 248L361 255L344 268L354 275Q331 286 319 278L286 273Z"/>
    <path d="M162 319Q193 304 207 320L217 317L211 327Q194 335 182 330Z"/>
  </g>
  <path stroke="#cef3d0" strokeWidth="1.2" fill="none" d="M509 215Q525 218 537 209M487 228L503 227M503 251L488 262M542 253L559 246M503 232h14m6 0h7m24 4h21m-60 6h15M320 269h14M186 323h11M536 354q-5 7 8 22M534 293q5-8 12-12M582 335l18 2M648 362q6 7 19 10M301 323q9 13-7 14"/>
  <path fill="#96b76c" stroke="#f6dfa0" d="M526 226L536 217L544 224L542 232L528 230Z"/>
</g>

const reliefBlocks = <defs>
  <g id="chart-crag">
    <path fill="#203b49" opacity=".25" d="M-37 0L-6-11L43-4L32 1L49 4L11 7L-30 4L-19 2Z"/>
    <path fill="currentColor" stroke="#344452" strokeWidth="1.2" d="M-40 0L-33-6L-27-17L-22-18L-16-32L-11-35L-2-53L4-48L9-36L12-35L17-23L23-22L30-10L41-3L29 0L23-1L18 2L-4-1L-13 3L-23-1Z"/>
    <path fill="#f7e8ab" opacity=".74" d="M-38-1L-32-6L-26-16L-21-17L-15-31L-10-34L-2-52L-5-32L-1-27L-7-24L-9-14L-17-11L-14-16L-23-9L-20-16L-30-5Z"/>
    <path fill="#223648" opacity=".52" d="M-2-51L4-46L8-35L12-34L16-22L26-13L31-8L25-10L37-3L20-1L16-7L16-4L10-10L9-5L-1-2L3-13L7-15L3-24L1-35Z"/>
    <path fill="url(#chart-hatch)" opacity=".65" d="M-2-46L8-36L18-19L25-18L31-7L38-4L21 0L13-6L6-7L-1 0L-8-5L-20-3L-16-11L-8-16L-4-27Z"/>
    <path fill="none" stroke="#334353" strokeWidth=".86" d="M-30-4L-21-12L-17-20L-11-26M-21-4L-11-10L-5-22M-15-19L-9-30L-7-31L-3-43M-5-5L-2-14L2-18L1-24M8-32L9-27L14-22L17-13L24-8M9-18L10-14L15-9M27-5L33-3"/>
    <path fill="#fff3c4" opacity=".75" d="M-18-5L-8-13L-10-8ZM-7-8L-5-19L-1-23ZM18-21L23-18L29-10Z"/>
  </g>
  <g id="chart-summit">
    <use href="#chart-crag" color="#72a8b5"/>
    <path fill="#f9ffff" stroke="#477285" strokeWidth=".85" d="M-32-9L-27-17L-22-18L-16-32L-11-35L-2-53L4-48L9-36L12-35L17-23L23-22L29-12L20-19L21-14L12-21L9-18L4-30L-2-35L0-27L-6-21L-10-10L-10-20L-17-15L-17-22L-21-15Z"/>
    <path fill="#a4d9e1" d="M-2-52L3-47L8-35L11-34L16-23L20-20L10-26L9-21L5-32L1-34ZM-4-40L-5-32L-11-27Z"/>
    <path fill="#fff" d="M-28-6L-15-13L-23-6ZM-9-4L-5-15L3-23L-3-14ZM0-8L4-14L5-11ZM13-15L22-8L15-11Z"/>
  </g>
  <g id="chart-hillock">
    <path fill="currentColor" d="M-29-1Q-20-2-11-12Q-4-21 5-17Q20-7 28-3Q23-3 16 0L18 2L4 1L-4 4Z"/>
    <path fill="#ffe496" opacity=".47" d="M-24-2Q-19-4-10-13Q-4-20 5-16Q0-15-4-10Q-10-5-24-2Z"/>
    <path fill="#304640" opacity=".36" d="M1-18Q19-9 29-3L9 0Q14-5 1-18Z"/>
    <path fill="none" stroke="#3d5546" strokeWidth=".9" d="M-29-1Q-20-2-11-12Q-4-21 5-17Q20-7 28-3M3-14Q9-12 12-7M4-10L8-6M17-1H25M-19 2H-10"/>
  </g>
  <g id="chart-dune">
    <path fill="url(#chart-dune-wash)" d="M-44 0C-16-6-8-20 7-17S25-3 49 1Q32-2 21 1T-9 1Z"/>
    <path fill="#b76b3d" d="M-4-16Q6-20 14-14Q26-3 47 1Q24-4 12-1Q12-14-4-16Z"/>
    <path fill="#db8c48" d="M-2-16Q18-4 4-1L13-1Q14-14-2-16Z"/>
    <path fill="none" stroke="#9b5e36" d="M-44 0C-16-6-8-20 7-17S25-3 49 1M-20 4H-4M4 6H13M2-12Q8-9 8-6"/>
    <path fill="none" stroke="#fff5c0" strokeWidth="1.6" d="M-33-2Q-13-11-7-13Q0-16 6-8"/>
  </g>
</defs>

const relief = <g>
  {impressions('crag', [[123,100,.55],[221,94,.68],[250,104,.66,-.7],[365,113,.85],[537,79,.8],[564,108,.66]], '#767496')}
  {impressions('summit', [
    [373,82,.89],[408,87,1.08,-1],[438,76,.84],[479,78,1.09,1.13],[533,79,.77,-.78],
    [339,104,.67,-.77],[375,117,.8],[412,106,1.48,1.18],[470,109,1.28,-1.18],[515,103,.81],
    [360,126,.51],[390,128,.88,-.92],[431,135,.65],[491,127,.71],
  ])}
  <g fill="#d9f9ed" stroke="#467d8a" strokeWidth=".8">
    <path d="M402 109L409 118L434 116L455 107L460 111L475 108L462 119L448 124L440 135L413 138L402 132L422 129L407 123Z"/>
    <path d="M391 130L386 139L399 143L410 142L405 137Z"/>
  </g>
  <path d="M400 113L408 122L431 124L453 115L462 117L438 129L424 131L403 126Z" fill="#79b8cd"/>
  {impressions('crag', [[299,165,.77],[275,182,.84,-.8],[309,189,.96,.89],[348,192,.61,-.69],[280,208,.62],[306,216,.47]], '#689682')}
  {impressions('crag', [[571,135,.84],[602,130,.75,-.65],[553,150,.67,-.73],[595,155,.91],[631,145,.58],[657,140,.52,-.54]], '#6c9d8a')}
  {impressions('crag', [[661,212,.59],[693,211,.88,-.92],[726,219,.79],[666,229,.65,-.65],[709,231,.6],[743,228,.53]], '#869872')}
  {impressions('crag', [[194,229,.69],[220,252,.8,-.66],[249,262,.61],[232,273,.43,-.56],[265,311,.49],[254,334,.67,-.63]], '#b57e54')}
  {impressions('dune', [
    [142,250,.68],[90,274,.9,-.87],[190,273,.82],[75,313,.7],[171,303,.8,-.94],[217,307,.49],
    [92,347,.94],[157,355,.83,-.96],[99,365,.53],[186,373,.6],
  ])}
  {impressions('hillock', [[359,219,1.25],[396,218,.91,-1],[416,233,.9],[362,240,1.13,1.5],[321,232,.81],
    [377,279,.65,1.07],[417,267,.66,-1],[473,286,.8,1.29],[473,306,.62,-.67],[341,346,.97,-1],[365,364,1.26,1.47],[404,361,.78],
    [623,250,.86],[653,258,1.15,-1.35],[605,266,1.22],[591,285,.84],[672,270,.62],
  ], '#8ab461')}
  {impressions('hillock', [[562,176,.76,-1],[452,188,.67,-1],[420,201,.8],[813,271,.86,-1.2],[801,290,.87],
    [660,358,.88,-1],[614,390,1.28],[581,404,1.1,-1],[568,426,.84],[436,389,1],[404,396,.97,-1],
    [308,389,.95],[281,392,.83,-1],[374,446,.97,-.85],[333,451,.73],[414,544,.74],[159,530,.79],
  ], '#70a56d')}
  {impressions('crag', [
    [697,428,.76],[728,426,1.04,-.89],[754,415,.78],[786,430,.87,-.91],[811,441,.66],
    [672,447,.71,-.65],[705,455,1.12,1.05],[748,453,.91,-1.09],[805,459,.97],[839,462,.54],
    [689,476,.61],[728,483,.84,-.82],[816,485,.66,-.78],[785,514,.76],[745,523,.59,-.6],[702,504,.52],
  ], '#8d779b')}
  {impressions('crag', [[236,33,.31],[631,51,.34],[861,95,.28],[54,419,.45],[594,538,.46],[612,528,.36,-.41],[815,554,.27]], '#758870')}
</g>

const floraBlocks = <defs>
  <g id="chart-pine">
    <path d="M-7 0Q3-4 12 0Q10 3-7 1" fill="#223d45" opacity=".32"/>
    <path d="M0-9V0" stroke="#493b37" strokeWidth="2.1"/>
    <path fill="currentColor" stroke="#243f42" d="M0-25L-5-15L-3-16L-7-9L-4-10L-9-4L-4-5L-5-3L0-4L6-3L5-5L9-4L4-11L7-10L3-16L5-15Z"/>
    <path fill="#dce18b" opacity=".7" d="M0-23L-4-16L-1-17L-5-11L0-14L-6-5L0-8L3-8L0-13L2-13L0-17Z"/>
    <path d="M-3-7L0-9L4-7M1-16L4-12" stroke="#244541" strokeWidth=".7" fill="none"/>
  </g>
  <g id="chart-wood">
    {impressions('pine', [[-7,-9,.72],[3,-9,.95],[13,-6,.77],[-16,-4,.76],[-4,0,.94],[7,1,.71],[17,3,.64]])}
  </g>
  <g id="chart-crown">
    <path d="M-12-1Q-5-5 17-2L11 0L17 1Q-4 6-12-1" fill="#253344" opacity=".24"/>
    <path fill="#493a39" d="M-2 1L-1-6L-6-13L0-10L3-17L2-9L7-13L2-6L2 0Z"/>
    <path fill="currentColor" stroke="#363e43" strokeWidth="1.1" d="M-7-8Q-17-9-12-16Q-14-21-8-21Q-5-30 3-26Q9-27 10-20Q15-19 13-13Q16-10 8-9Q6-5 1-7Q-4-5-7-8Z"/>
    <path fill="#fff9ad" opacity=".58" d="M-12-14Q-12-19-8-20Q-6-28 1-25Q5-26 6-22Q1-23 2-20L-1-21L-4-17Q-10-18-8-14Z"/>
    <path fill="#243844" opacity=".25" d="M-10-10Q-2-9 1-14Q7-13 6-17Q10-16 11-18L13-12L8-10Q5-6 1-8Q-4-6-10-10Z"/>
    <path stroke="#fff0a7" fill="none" strokeWidth="1.3" opacity=".66" d="M-9-12L-7-11M-1-17L1-18M7-21L8-19"/>
  </g>
  <g id="chart-grove">
    {impressions('crown', [[-7,-10,.73],[6,-8,.87],[15,-3,.57],[-15,-2,.62],[-2,1,.83],[8,4,.55]])}
  </g>
  <g id="chart-sakura">
    <use href="#chart-crown" color="#d77591"/>
    <path fill="#ffb8c3" d="M-11-12Q-15-16-9-18Q-12-20-6-21Q-4-28 3-24Q9-24 8-20Q4-22 5-18L2-19Q-3-16-6-18Q-9-18-11-12M-5-11Q-5-17-1-15Q3-19 5-14Q2-15 2-12Q-2-14-5-11"/>
    <path d="M-10-15h1m4-7h2m4 1h1m3 4h1m4 3h1m-15 1h1m-6 2h1" stroke="#fff2db" strokeWidth="1.8"/>
  </g>
  <g id="chart-palm">
    <path d="M-7 0H12" stroke="#b8773c" strokeWidth="2"/>
    <path d="M0 0Q-4-13 1-21" stroke="#754733" strokeWidth="3" fill="none"/>
    <path d="M0-20Q-10-30-15-19Q-9-21-4-18Q-12-18-11-9Q-6-16 0-17Q7-15 9-9Q12-14 5-19Q11-20 14-17Q14-26 4-23Q8-29 12-28Q6-32 0-23Q-4-31-9-30Z" fill="#569464" stroke="#355640"/>
    <path d="M-12-21L-7-22L-2-20M1-21L7-26M-7-14L-3-17" fill="none" stroke="#dec770"/>
  </g>
  <g id="chart-flowers">
    <path d="M-15-3L-12 0L-8-4M-2 0L-4-6M3 0L5-4M8-6L10-2L15-6" fill="none" stroke="#547542" strokeWidth="1.4"/>
    <path d="M-13-4h.6M-4-6h1M5-4h.6M15-6h.3" stroke="#fffbca" strokeWidth="3.2"/>
    <path d="M-8-8h.1M10-7h1M-2-2h.3" stroke="currentColor" strokeWidth="3.8"/>
  </g>
</defs>

const woodland = <g>
  {impressions('wood', [[111,128,.95],[96,147,.78],[201,80,.55],[218,115,.89],[219,156,.75],[189,180,.94,-.78],[140,182,.62],[113,176,.8]], '#465477')}
  {impressions('pine', [[126,142,.81],[131,153,.62],[197,162,1.13],[174,178,.82],[230,131,.56],[204,118,.75]], '#645690')}
  {impressions('wood', [
    [275,107,.79],[308,116,.72,-.85],[249,137,.59],[346,155,.87],[377,170,.92,-.92],[404,157,.71],
    [528,119,.8],[530,145,.97,-.91],[474,152,.77],[564,59,.66],[553,80,.64],[602,108,.59],
  ], '#35636b')}
  {impressions('wood', [
    [213,199,1.18],[180,207,.72,-.87],[243,224,.78],[270,227,.64],[320,195,.65],[342,215,.8],
    [432,175,.78],[380,199,.66],[489,206,.82],[516,195,1.07,-.93],[550,185,.77],
    [582,170,.83],[613,182,.69,-.8],[638,105,.89],[672,101,.84,-.85],[785,87,.68],[811,115,.55],
    [810,185,.86],[756,205,.94],[787,206,.72],[828,300,.91],[773,331,.73],[799,326,.62,-.68],
  ], '#376c55')}
  {impressions('grove', [
    [238,188,.84],[285,247,.68],[361,181,.78],[409,185,.69],[456,240,.78],[482,221,.71],
    [522,273,.68],[579,217,.72],[607,219,.79],[635,196,.91],[640,230,.64],[589,245,.65],
    [660,156,.74],[668,181,.61],[773,191,.74],[808,163,.77],[751,245,.8],[771,263,.65],
    [611,311,.94],[593,321,.68],[657,345,.73],[757,357,.6],[803,316,.62],
    [322,304,.71],[278,331,.53],[320,369,.84],[289,377,.65],[354,390,1.14],[380,404,.91,-.82],
    [399,428,.79],[424,408,.63],[508,360,.76],[528,395,.67],[476,375,.93],[478,402,.61],
    [579,376,1.05],[607,383,.74],[637,405,.95,-.76],[597,426,.8],[560,450,.93],[562,467,.67],
    [539,500,.62],[548,519,.61],[414,538,.7],[388,519,.59],[334,466,.79],
    [138,462,.82],[184,425,.74],[248,416,.78],[282,428,.63],[274,472,.7],[251,534,.69],[194,544,.93],
  ], '#518452')}
  {impressions('pine', [
    [43,113,.63],[50,106,.45],[284,47,.46],[621,51,.44],[841,222,.38],[280,148,.74],
    [314,123,.76],[324,123,.55],[565,157,1.05],[576,157,.63],[646,150,.79],[633,154,.75],
    [658,173,.87],[680,178,.94],[758,189,.78],[763,184,.55],[791,165,.82],
    [256,225,.68],[245,244,.73],[279,308,.66],[269,301,.51],[294,323,.64],
    [349,302,.79],[358,298,.66],[388,382,.74],[403,376,.62],[441,360,.84],[451,362,.66],
    [611,336,.73],[619,330,.62],[636,287,.66],[701,246,.62],[716,240,.7],[786,280,1.12],
    [776,285,.78],[743,363,.78],[734,358,.53],[804,338,.51],[831,307,.82],[820,294,.63],
    [458,399,.74],[545,386,.9],[559,389,.74],[617,447,1.1],[631,438,.89],[614,461,.65],
    [650,437,.71],[664,419,.69],[679,392,.56],[701,409,.57],[736,488,.46],[724,498,.68],
    [673,485,.82],[682,494,.67],[806,505,.64],[823,477,.56],[829,464,.43],[823,419,.62],
    [627,527,.53],[584,541,.46],[392,539,.67],[158,527,.86],[145,518,.76],[117,500,.84],
  ], '#2f6054')}
  {impressions('crown', [
    [376,246,.74],[390,248,.48],[395,239,.63],[448,205,.5],[468,210,.66],[532,227,.5],
    [498,288,.75],[357,322,.75],[362,317,.57],[479,324,.76],[470,330,.59],[334,352,.52],
    [432,352,.87],[421,349,.62],[458,379,.56],[515,377,.68],[538,366,.55],
    [565,311,.77],[609,282,.72],[632,302,.58],[691,363,.68],[713,356,.56],[638,262,.63],
    [733,189,.5],[734,238,.64],[224,391,.58],[147,455,.75],[276,497,.72],[141,517,.6],
    [69,412,.63],[49,424,.59],[69,472,.45],[253,525,.81],[376,486,.76],[362,498,.67],[521,527,.67],
  ], '#86a94f')}
  {impressions('palm', [[182,322,.81],[170,318,1.06,-.95],[209,337,.68],[202,339,.91,-.89],[77,257,.65]])}
  {impressions('flowers', [
    [399,270,.83],[419,257,.76],[442,261,.97],[465,276,.64],[481,299,.74],[382,285,.8],
    [372,309,.7],[400,303,1],[458,308,.9],[455,338,.71],[419,346,.75],[349,338,.7],
    [399,391,.61],[452,371,.81],[299,366,.59],[486,347,.8],[579,309,.6],[618,413,.7],
  ], '#e8735b')}
  {impressions('flowers', [[390,299,.68],[444,276,.66],[466,291,.81],[350,278,.72],[372,331,.73],[436,332,.64],[502,305,.66],[385,257,.57],[406,240,.55],[570,419,.59]], '#f8ba32')}
</g>

const north = <g stroke="#313447" strokeWidth="1.2">
  <defs>
    <g id="chart-spire">
      <path fill="#8273a1" d="M-8 0L-6-28L-9-32L-8-41H8L9-32L6-28L8 0Z"/>
      <path fill="#493f74" stroke="none" d="M0-40H7V-31L5-28L7-1H0Z"/>
      <path fill="#f9ce82" d="M-10-29H10L8-32H-8ZM-9-6H9V-3H-9Z"/>
      <path d="M-5-38V-34M0-39V-34M5-38V-34M-3-22V-17M3-19V-15" stroke="#ffdf93" strokeWidth="2"/>
      <path fill="#473b71" d="M-12-40Q-3-49 0-65Q3-49 12-40Z"/>
      <path fill="#9984bb" stroke="none" d="M-9-42Q-4-46 0-61L-2-42Z"/>
      <path stroke="#f4c472" strokeWidth="1.8" d="M-10-41H10M0-61V-67"/>
    </g>
    <g id="chart-dome">
      <path fill="#f9efcc" d="M-15 0V-26H15V0Z"/>
      <path fill="#aab3b5" stroke="none" d="M2-26H14V0H5Z"/>
      <path fill="#465870" d="M-3 0V-13Q0-20 3-13V0ZM-12-6V-16Q-10-21-8-16V-6ZM8-6V-16Q10-21 12-16V-6Z"/>
      <path fill="#ffffdf" d="M-16-26C-17-41-6-41 0-51C6-41 17-41 16-26Z"/>
      <path fill="#b8c9c6" stroke="none" d="M0-49Q17-38 15-27H6Q9-35 0-49"/>
      <path fill="none" stroke="#ba8b4c" d="M0-54V-48M-9-26Q-9-39 0-47Q9-39 9-26M0-40V-26"/>
      <path fill="#f6c870" stroke="#785637" d="M-18-26H18V-22H-18ZM-16-4H-6V-1H-16ZM6-4H16V-1H6ZM-3-47L0-56L3-47Z"/>
    </g>
    <g id="chart-belfry">
      <path fill="#f5edd1" d="M-5 0V-31L-7-33V-47H7V-33L5-31V0Z"/>
      <path fill="#90a5aa" stroke="none" d="M1 0V-46H6V-34L4-31V0Z"/>
      <path fill="#354b62" d="M-2-37V-43Q0-47 2-43V-37ZM-1-24V-14H1V-24Z"/>
      <path fill="url(#chart-gilt)" d="M-9-47Q-3-53 0-68Q3-53 9-47ZM-8-36H8V-33H-8Z"/>
    </g>
  </defs>
  {/* Observatory, standing above the violet moor */}
  <path fill="#574c6c" d="M106 129L136 114H196L215 126L201 140L169 144L128 141Z"/>
  <path fill="#9383ac" d="M108 126L121 110L143 114L174 103L212 116L210 127L169 133L142 127L134 132Z"/>
  {impressions('spire', [[124,120,.74],[142,111,1.03],[184,110,.94],[198,122,.66]])}
  <path fill="#78629b" d="M130 124V109L143 96H185L191 111V124Z"/>
  <path fill="#413956" d="M124 111L142 94H181L196 111Z"/>
  <path stroke="#ffd98c" strokeWidth="2.3" d="M134 115V119M140 115V119M181 115V119M187 115V119M127 110H194"/>
  <g transform="translate(162 112)">
    <path fill="#9d88b6" d="M-14 0L-11-22L-16-27V-44H16V-27L11-22L14 0Z"/>
    <path fill="#534070" stroke="none" d="M-1 0V-43H15V-28L10-22L12 0Z"/>
    <path fill="#49366a" d="M-20-42C-21-65 0-70 11-57Q19-50 19-42Z"/>
    <path fill="#9276b5" stroke="none" d="M-17-47Q-10-66 4-59Q-7-58-8-46Z"/>
    <path d="M-18-42H18M-16-28H16M-11-20H10M-11-6H10" stroke="#e9b765" strokeWidth="2.5"/>
    <path fill="#ffe59c" d="M-12-31V-36Q-10-40-8-36V-31ZM-3-31V-37Q0-42 3-37V-31ZM8-31V-36Q10-40 12-36V-31Z"/>
    <g transform="translate(4 -52) rotate(-29)">
      <path fill="#635583" d="M-4-3L24-6V6L-4 3Z"/>
      <path fill="#f9c070" d="M1-4H5V4H1ZM12-5H15V5H12ZM21-7H27V7H21Z"/>
      <ellipse cx="27" rx="2.4" ry="6.8" fill="#a3fff5"/>
    </g>
    <path fill="#ffe591" stroke="#704f58" strokeWidth=".7" d="M-16-78A9 9 0 1 0-6-65Q-18-64-16-78Z"/>
    <g transform="translate(0 -73)" stroke="#fcd276" fill="none" strokeWidth="1.45">
      <circle r="10" fill="#574978" strokeWidth="2"/>
      <ellipse rx="5" ry="10" transform="rotate(22)"/>
      <ellipse rx="13" ry="3.5" transform="rotate(-22)"/>
      <path d="M0 10V14M0-13V-10"/>
    </g>
  </g>
  <path fill="#343350" stroke="#dfad66" strokeWidth="2" d="M150 135V117L161 108L172 117V135Z"/>
  <path stroke="#ffca7d" d="M158 118V129M164 118V129"/>
  {impressions('spire', [[127,139,.58],[193,137,.61]])}
  {/* White stone city, on a terraced headland */}
  <path fill="#526370" d="M673 139L693 128H777L805 140L786 151L743 154L684 148Z"/>
  <path fill="#f4e0ab" d="M675 131L696 120H780L802 132V141L741 148L675 139Z"/>
  {impressions('belfry', [[706,121,.92],[768,122,.9],[785,131,.64],[685,134,.68]])}
  {impressions('dome', [[697,133,.83],[779,134,.81],[719,119,.9],[754,120,.91],[736,118,1.26,1.23]])}
  <g transform="translate(736 50)">
    <path d="M0-10V10M-10 0H10M-6-6L6 6M-6 6L6-6" strokeWidth="2.6" stroke="#a56134"/>
    <circle r="6.3" fill="#ffea92" stroke="#946039"/><circle r="3" fill="#d58e45" stroke="none"/>
  </g>
  <path fill="#f8edc9" d="M679 143V129L708 131L719 126L743 133L764 127L790 131V143L738 151Z"/>
  <path fill="#7e97a0" d="M681 130L710 132L717 129V144L679 142ZM761 129L789 132V142L761 144Z"/>
  <path fill="none" stroke="#fef4cb" strokeWidth="3" d="M683 132V141M690 132V141M697 132V142M704 132V142M711 132V143M765 131V141M772 131V141M779 132V141M786 132V141"/>
  {impressions('dome', [[678,145,.63],[794,143,.59],[713,144,.71],[763,145,.73]])}
  {impressions('dome', [[738,150,.8,.92]])}
</g>

const ruins = <g stroke="#794431" strokeWidth="1.2">
  <path fill="#c78043" d="M65 277L86 242L105 270L156 273L164 279L133 283L97 278Z"/>
  <path fill="#ffe29c" d="M64 276L86 242L84 272Z"/>
  <path stroke="#ae683d" d="M76 262L86 260L93 262M71 269L85 265L99 269" fill="none"/>
  <path fill="#af613b" stroke="none" d="M70 293L84 283L159 282L175 292L134 301L95 292Z"/>
  <path fill="#dda056" d="M84 288L91 280L137 276L163 285L159 292L95 294Z"/>
  <path d="M100 272L103 233L109 224L114 234L117 272ZM126 268L129 244L139 241L143 270Z" fill="#ffc976"/>
  <path fill="#bd6c3e" d="M109 224L114 234L117 272L109 271ZM134 243L139 241L143 270L134 269Z"/>
  <path d="M96 283V258L91 253L94 247L122 244L130 250L135 248L152 252L148 259V285H137V270C132 249 108 254 108 270V283Z" fill="#ffe29a"/>
  <path fill="#286c75" d="M94 248L118 245L122 250L94 252ZM133 250L148 252L146 255L132 253Z"/>
  <path fill="#ae5c3b" d="M103 283V264Q117 244 134 263Q116 251 108 268V283ZM143 258L149 254L148 285H143Z"/>
  <path d="M95 266H109V269H95ZM135 266H149V269H135ZM92 253L121 251L126 254L133 252L149 255L147 259L129 257L123 259L118 256L96 258Z" fill="#cb8648"/>
  <path fill="#ffd28a" d="M83 285L84 267L80 264L82 260H91L93 265L91 266V285ZM158 290L161 267L166 263L169 289ZM79 288L82 282H94L98 288ZM135 286L139 279H150L155 286Z"/>
</g>

const easternBuildings = <defs>
  <g id="chart-hall" stroke="#522e36" strokeWidth="1.4">
    <path fill="#9a393a" d="M-24-18H24V0H-24Z"/>
    <path fill="#ffc266" d="M-20-15H-13V-6H-20ZM-8-15H8V-6H-8ZM13-15H20V-6H13Z"/>
    <path stroke="#643031" d="M-4-15V-6M0-15V-6M4-15V-6M-20-10H-12M12-10H20"/>
    <path fill="#e9613b" d="M-26-19H-22V-3H-26ZM22-19H26V-3H22ZM-12-18H-9V-3H-12ZM9-18H12V-3H9ZM-29-4H29V0H-29Z"/>
    <path stroke="#ffba61" d="M-27-3H27"/>
    <path fill="url(#chart-gilt)" d="M-34-24Q-23-19-13-32L-16-36Q0-33 16-36L13-32Q24-19 34-24L29-18Q0-15-29-18Z"/>
    <path fill="none" d="M-14-32H14M-33-23Q-26-20 0-21Q25-20 33-23"/>
    <path stroke="#a8522e" strokeWidth=".85" d="M-12-30L-21-22M12-30L21-22M-7-30L-12-22M7-30L12-22M-3-30L-4-22M3-30L4-22"/>
    <path stroke="#ffe595" d="M-29-20Q0-16 29-20"/>
  </g>
  <g id="chart-house" stroke="#462d3a" strokeWidth="1.2">
    <path fill="#493449" d="M-21-1L-14-5H18L26 1L9 4H-15Z" opacity=".52"/>
    <path fill="#a46249" d="M-17 0V-16H17V0Z"/>
    <path fill="#ffcf78" d="M-14-13H-5V-4H-14ZM5-13H14V-4H5Z"/>
    <path d="M-17-2H17M-10-13V-4M10-13V-4M-14-9H-5M5-9H14M-17-15H17" stroke="#6e4435"/>
    <path fill="#4c3241" d="M-3 0V-13H3V0Z"/>
    <path fill="currentColor" d="M-24-19Q-13-16-1-31Q6-21 24-19L20-15Q0-13-20-15Z"/>
    <path fill="#fff1cd" d="M-1-28L-9-19H8Z"/>
    <path stroke="#553545" fill="none" d="M-15-17L0-29L15-17"/>
    <path stroke="#f3b665" d="M-22-17Q0-14 22-17M0-29V-32"/>
    <path stroke="#b7e0cc" fill="none" strokeWidth="1" d="M-22-19Q-16-18-9-22M11-21L20-19"/>
    <path fill="#fa9c4c" d="M-20-14Q-16-11-20-7Q-24-11-20-14M20-14Q24-11 20-7Q16-11 20-14"/>
  </g>
</defs>

const palace = <g>
  <path fill="#693f3f" d="M641 302L675 293H766L800 306L778 322L697 327L654 316Z"/>
  <path fill="#ffc574" stroke="#653d38" d="M648 295L682 282L773 284L795 305L753 314H691L641 305Z"/>
  {impressions('hall', [[677,285,.72],[759,285,.72],[677,295,.69,.83],[759,295,.69,.83]])}
  <path d="M718 220V240" stroke="#733735" strokeWidth="2.5"/>
  <path d="M718 221Q724 225 733 222L725 231H718Z" stroke="#562f39" fill="#d14932"/>
  {impressions('hall', [[718,262,.87],[718,282,1.04],[718,304,1.19,1.29]])}
  <path d="M645 307L683 301L749 300L790 307V313L756 318L683 319L645 313Z" fill="#a53834" stroke="#482c36" strokeWidth="1.4"/>
  <path d="M645 305L684 300H751L790 305M647 312L687 316H749L788 312" stroke="#ffcd78" fill="none" strokeWidth="2.2"/>
  {impressions('hall', [[652,312,.54],[783,312,.54],[684,319,.6],[753,319,.6]])}
  <path d="M704 306H732L738 322H698Z" fill="#ffe4a8" stroke="#763339"/>
  <path d="M704 309H732M703 312H733M702 315H734M701 318H735" stroke="#a65c34"/>
  {impressions('crown', [[649,309,.64],[661,319,.73],[671,321,.58],[769,324,.6],[780,320,.7],[790,312,.62]], '#627646')}
</g>

const village = <g>
  {impressions('sakura', [
    [405,453,1.05],[418,445,.76],[427,451,1.27],[440,441,.86],[460,442,1.05],[476,453,1.09],[490,448,.88],
    [501,464,1.15],[392,474,.93],[384,464,.66],[416,473,.71],
  ])}
  <path d="M391 489L404 454L464 450L502 470L506 492L465 508L414 500Z" fill="#a87766" opacity=".55"/>
  <path d="M399 465L473 448M482 466L492 478M407 489L432 494" stroke="#f3c994" strokeWidth="2.5"/>
  {impressions('house', [[413,470,.7],[477,464,.87],[498,482,.74],[424,484,1.01]], '#275a70')}
  {impressions('house', [[445,449,.79],[481,486,.93]], '#437e79')}
  <path fill="#a85e49" stroke="#4c3440" d="M431 444H463V465H431Z"/>
  <path stroke="#ffcb82" strokeWidth="3.7" d="M436 451V458M442 451V458M452 451V458M458 451V458"/>
  {impressions('house', [[447,465,1.02,1.25]], '#37527a')}
  {impressions('sakura', [[400,490,1.21],[408,498,.88],[503,492,1.01],[517,484,.61],[490,506,.97],[521,514,.6],[440,539,.74],[467,540,.85],[416,522,.79]])}
  <g transform="translate(383 476)" stroke="#52343b">
    <path fill="#d15337" d="M-9 0L-8-23H-5L-6 0ZM6 0L5-23H8L9 0ZM-12-18H12V-15H-12Z"/>
    <path fill="#d55336" d="M-15-25Q0-22 15-25L13-21Q0-18-13-21Z"/>
    <path fill="#283c50" d="M-16-27Q0-24 16-27L15-24Q0-21-15-24Z"/>
  </g>
  <path d="M382 486l2 1m5-42 2-1m20 5 1 2m6-26 2-1m8 64 3-1m-13 7 1-1m92-29 1-1m-12 36 2 1m-12 17 2-1m-42 13 2 1m-18-121 2-1m52 4 1 1" stroke="#ffbdcc" strokeWidth="2.8"/>
</g>

const fields = <g stroke="#92622e" strokeWidth="1.1" fill="#e3a340">
  <defs>
    <pattern id="chart-furrows" width="6" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(47)">
      <path stroke="#fcea90" strokeWidth="2.2" d="M2 0V8"/>
      <path stroke="#825332" strokeWidth=".85" d="M4 0V8"/>
    </pattern>
    <pattern id="chart-wheat" href="#chart-furrows" patternTransform="rotate(-48)"/>
  </defs>
  <path d="M153 433L199 408L225 425L177 450ZM127 470L165 450L206 472L158 491ZM115 482L151 497L144 512L106 496ZM164 498L209 477L240 494L196 523ZM210 525L248 500L275 518L239 544ZM206 407L225 391L257 403L231 420ZM215 454L251 426L282 439L249 469Z"/>
  <path fill="url(#chart-furrows)" d="M153 433L199 408L225 425L177 450ZM115 482L151 497L144 512L106 496ZM164 498L209 477L240 494L196 523ZM215 454L251 426L282 439L249 469Z"/>
  <path fill="url(#chart-wheat)" d="M127 470L165 450L206 472L158 491ZM210 525L248 500L275 518L239 544ZM206 407L225 391L257 403L231 420Z"/>
  <path fill="#a5af4e" d="M250 482L261 467L277 484L267 500ZM146 446L151 438L169 448L149 458L137 452ZM161 527L178 518L198 532L176 540Z"/>
</g>

const mill = <g stroke="#503937" strokeWidth="1.35">
  <defs>
    <g id="chart-windmill">
      <path fill="#785136" d="M-22 0L5-6L29 1L9 5Z" opacity=".6"/>
      <path fill="#f6df9b" d="M-15 0L-9-42H9L15 0Z"/>
      <path fill="#b27545" d="M4-41H9L15 0H9Z"/>
      <path fill="#653732" d="M-4 0V-8Q-1-15 2-8V0ZM-5-19V-25H-1V-19Z"/>
      <path fill="#d25934" d="M-15-37Q-7-47 0-55Q9-46 14-37Z"/>
      <path fill="#ac5730" d="M-17-18H17V-15H-17Z"/>
      <path d="M-15-18V-23H14V-18M-9-23V-18M-2-23V-18M6-23V-18" fill="none" strokeWidth="1"/>
      {[32,122,212,302].map(angle => <g key={angle} transform={`translate(0 -37) rotate(${angle})`}>
        <path fill="#fff0c2" d="M0-8L-6-8L-9-34H0Z"/>
        <path d="M-6-14H0M-7-20H0M-7-26H0M-8-31H0" stroke="#b38351" strokeWidth=".87"/>
        <path d="M0 0V-35" strokeWidth="2"/>
      </g>)}
      <circle cy="-37" r="4" fill="#d48c3e"/>
    </g>
  </defs>
  <path fill="#e7c88d" d="M137 466V450L146 440L161 443L171 453V465ZM217 462V445L232 434L255 445V461Z"/>
  <path fill="#ba5235" d="M133 454L146 439L164 441L173 454L148 451L145 444L139 454ZM214 448L231 432L249 433L261 448L239 449L230 436L222 448Z"/>
  <path fill="#704139" d="M141 465V455H147V465ZM158 456H164V461H158ZM225 462V451H232V462ZM242 452H249V457H242Z"/>
  {impressions('windmill', [[259,448,.6],[182,463,1.07]])}
  {impressions('crown', [[139,471,.65],[165,473,.6],[253,466,.66],[233,473,.48]], '#849837')}
  <path fill="#f1c237" stroke="#935634" d="M172 481Q171 460 182 481ZM111 490Q116 469 123 490ZM120 493Q127 469 134 493ZM235 522Q238 504 247 522Z"/>
</g>

const mine = <g stroke="#332a49" strokeWidth="1.4">
  <defs>
    <g id="chart-quartz">
      <path fill="#9462d7" d="M-5 1L-11-26L-1-45L9-31L7-2Z"/>
      <path fill="#e7c6ff" d="M-11-26L-1-45L-4-25L-1-3L-6 1Z"/>
      <path fill="#59368a" d="M-4-25L9-31L7-2L-1-3Z"/>
      <path fill="#bc80ef" stroke="none" d="M-3-24L7-29L0-5Z"/>
      <path d="M-1-42L-4-25L6-30M-10-24L-8-15" fill="none" stroke="#fff1fc"/>
    </g>
    <g id="chart-seam">
      <path fill="#533a72" d="M-23 0L-2-11L19-3L25 2L8 5L0 3L-8 5Z"/>
      <use href="#chart-quartz" transform="translate(-5 -1) rotate(-34) scale(.71)"/>
      <use href="#chart-quartz" transform="translate(6) rotate(40) scale(.64)"/>
      <use href="#chart-quartz" transform="rotate(9)"/>
      <path fill="#b17ae8" d="M-18 1L-13-6L-7-3L-9 2ZM4 3L7-6L16-3L13 3Z"/>
    </g>
  </defs>
  {impressions('seam', [[698,448,.66],[744,438,.92],[777,450,1.22],[804,468,.74],[818,447,.56],[727,483,.65],[785,498,.6],[746,510,.47]])}
  <path fill="#494056" d="M706 468L722 449L734 442L748 449L756 468Z"/>
  <path fill="#231e38" d="M720 467V454Q731 439 742 454V467Z"/>
  <path fill="#c89153" d="M714 468L718 447H723L720 468ZM740 468L738 447H743L746 468ZM714 451V446L729 442L747 446L746 451L729 447Z"/>
  <path d="M729 457V460M733 457V460" stroke="#ffd38f" strokeWidth="2.4"/>
  <path fill="#75547e" d="M699 471L705 462L713 465L717 470L722 471L716 475ZM746 476L751 463L758 464L763 473Z"/>
</g>

const meadow = <g stroke="#464943" strokeWidth="1.05">
  <path fill="#758b55" opacity=".6" stroke="none" d="M382 273Q429 221 475 270Q437 249 382 273Z"/>
  <path fill="#f4e4b8" d="M389 271L391 256L396 252L400 257L398 267ZM405 262L407 244L415 245L414 258ZM436 257L438 243L445 246L445 261ZM453 262L452 248L457 246L462 265ZM466 271L469 256L475 259L473 273Z"/>
  <path fill="#747b69" d="M395 268L396 254L400 257L398 267ZM410 260L411 245H415L414 258ZM441 258L442 245L445 246L445 261ZM457 263V246L462 265ZM470 272L472 258L475 259L473 273Z"/>
  <path fill="#dace9f" d="M435 247V241L458 241L462 245L460 249Z"/>
  <path fill="none" stroke="#619055" strokeWidth="2.5" d="M388 271L395 270L401 266M405 262L414 258M434 257L442 259M451 262L459 264M466 271L472 273"/>
  {impressions('flowers', [[399,272,.74],[447,266,.69],[468,276,.82]], '#eb8965')}
</g>

const maritime = <g>
  <defs>
    <g id="chart-ship">
      <path d="M-34 0Q-21-3-14 0Q0 3 20-1L26-4M-23 4H8M-15 7H0M17 3H25" fill="none" stroke="#93dbcb" strokeWidth="1.2"/>
      <g stroke="#37313a" strokeWidth="1.2">
        <path d="M-6-3V-36M-15-8V-26M4-5L25-14" stroke="#3d3732" strokeWidth="2"/>
        <path d="M-6-37L-21-34L-6-31Z" fill="#ea7354"/>
        <path d="M-17-25L-8-11L-22-12Q-18-17-17-25ZM-5-32Q3-28 7-12L-11-11Q-5-19-5-32ZM0-29L21-12L10-13Q8-21 0-29Z" fill="#ffebbe"/>
        <path d="M-22-10L-5-6L22-10L14-1H-15Z" fill="#81513c"/>
        <path d="M-19-8Q-1-2 19-8" stroke="#fac675" fill="none"/>
      </g>
    </g>
    <path id="chart-gulls" fill="none" stroke="#b5e4cf" strokeWidth="1.4" d="M-14-2Q-9-2-8 2Q-6-2-2-2M1-9Q4-9 6-6Q9-9 12-9M12 4Q17 4 18 7Q19 4 23 4"/>
    <path id="chart-swell" stroke="#9ed7bd" fill="none" d="M-28-3Q-17 3-10-4Q-6 0 0-5Q5 1 10-3Q18 1 25-4M-14 2Q-3 4 1 0Q5 2 12 2M-6 6H2"/>
  </defs>
  {impressions('ship', [[52,68,.94],[848,57,.72,-.72],[649,565,.99,-1]])}
  {impressions('gulls', [[86,26,.64],[46,180,.8,-.8],[308,37,.74],[691,26,.72,-.72],[95,560,.8],[868,236,.72],[852,529,.77,-.77]])}
  {impressions('swell', [[66,200,.86],[32,377,.66],[98,417,.53],[37,529,.85],[281,578,.9],[518,578,.63],[752,566,.82],[876,146,.71],[669,44,.52],[455,15,.65],[152,24,.77]])}
</g>

// The grain filter is confined to a small, repeated tile, independent of the map's size.
const paper = <g>
  <defs>
    <filter id="chart-grain" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".76" numOctaves="3" seed="37" stitchTiles="stitch"/>
      <feColorMatrix values="1.8 0 0 0 -.38  1.8 0 0 0 -.42  1.8 0 0 0 -.5  0 0 0 0 1"/>
    </filter>
    <pattern id="chart-paper" width="136" height="117" patternUnits="userSpaceOnUse">
      <rect width="136" height="117" filter="url(#chart-grain)"/>
    </pattern>
  </defs>
  <path d="M0 0H900V600H0Z" fill="url(#chart-paper)" opacity=".135"/>
</g>

export function Chart() {
  return <svg viewBox="0 0 900 600" aria-hidden="true" strokeLinejoin="round" strokeLinecap="round">
    {inks}
    {reliefBlocks}
    {floraBlocks}
    {easternBuildings}
    {ocean}
    {terrain}
    {rivers}
    <path d={coast} stroke="#ffdca5" strokeWidth="1.6" fill="none"/>
    {relief}
    {fields}
    {woodland}
    {north}
    {ruins}
    {palace}
    {village}
    {mill}
    {mine}
    {meadow}
    {maritime}
    {paper}
  </svg>
}
