'use strict';
// Hostile text (SPEC.md 3 and 7.5) and unusual Unicode (SPEC 2.1, 2.2, 3.1). Each case runs in a process of
// its own with a time limit.
const { check, num, err } = require('./harness');

// text: the text that &, MID, UPPER and REPT produce is at most 100,000 code points
check('text: REPT past 100,000 characters gives #LIMIT!', { formula: '=REPT("x", 100001)' }, err('#LIMIT!'));
check('text: REPT with a huge count gives #LIMIT! at once', { formula: '=REPT("ab", 1e300)' }, err('#LIMIT!'));
check(
  'text: doubling a text through cells stops at the limit',
  () => {
    const cells = { A1: 'x' };
    for (let r = 2; r <= 40; r++) cells[`A${r}`] = `=A${r - 1}&A${r - 1}`;
    return { formula: '=LEN(A40)', cells };
  },
  err('#LIMIT!'),
);
check('text: UPPER can lengthen a text, and the limit applies to its result', { formula: '=LEN(UPPER(REPT("ß", 60000)))' }, err('#LIMIT!'));
check('text: the limit counts code points, not UTF-16 units', { formula: '=LEN(REPT("😀", 100000))' }, num(100000));
check('text: joining a 150,000-character cell gives #LIMIT!', () => ({ formula: '=A1&""', cells: { A1: 'y'.repeat(150000) } }), err('#LIMIT!'));
check('text: IFERROR cannot catch #LIMIT!', { formula: '=IFERROR(REPT("x", 200000), "ok")' }, err('#LIMIT!'));

// unicode: only ASCII letters, digits and the four whitespace characters count outside text
check('unicode: a no-break space is not whitespace', { formula: '=1+ 2' }, err('#SYNTAX!'));
check('unicode: a byte order mark is not whitespace', { formula: '=﻿1+1' }, err('#SYNTAX!'));
check('unicode: full-width digits are not digits', { formula: '=１+1' }, err('#SYNTAX!'));
check('unicode: the long s (U+017F) is not a letter, though it upper-cases to S', { formula: '=ſum(1,2)' }, err('#SYNTAX!'));
check('unicode: a no-break space around numeric text is not removed', { formula: '=" 12"+1' }, err('#VALUE!'));
