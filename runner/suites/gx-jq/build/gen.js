'use strict';
// Seeded generator of gx-jq cases: random filters composed from a grammar over random JSON inputs.
// It only writes filters and inputs. build.js runs /usr/bin/jq (1.7) on each candidate, drops those that do not
// end within 1 s, are compile errors or are not deterministic, and stores what jq printed as the expected result.
// A filter is a pipeline of typed stages (the type of `.` is tracked so that most pipelines make sense), with a
// small share of deliberately mismatched stages so that jq's error messages are exercised too.

function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const R = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
  return R;
}

const WORDS = ['apple', 'Banana', 'cherry', 'date', 'Elder berry', 'fig', 'grape', 'kiwi', 'lemon', 'mango', 'nut', 'olive', 'pear', 'a,b', 'x y z', 'Zed', 'alpha1', 'beta22', 'q', '', 'Ünï', 'naïve café', '日本', 'smile😀', 'tab\there', 'it\'s', 'say "hi"', 'UPPER', 'MiXed', '42', 'a-b-c', 'foo.bar'];
const ASCII_WORDS = WORDS.filter((w) => /^[\x20-\x7e]*$/.test(w));
const KEYS = ['a', 'b', 'c', 'name', 'id', 'x', 'key one', 'Z', 'n1', 'é'];

function inputs(R) {
  const num = () => (R.chance(0.75) ? R.int(-9, 40) : R.pick([0.5, 1.5, 2.5, -0.5, 0.1, 3.75, 100, 1000, -1, 0, 12.25, 1e3, 99.9]));
  const word = () => R.pick(WORDS);
  const aword = () => R.pick(ASCII_WORDS);
  const list = (n, f) => Array.from({ length: n }, f);
  const rec = () => {
    const o = { name: aword(), age: R.int(0, 60), score: R.chance(0.2) ? null : R.pick([1.5, 2.5, 3, 4.25, 0, 10, 7.5, 9.75]), tags: list(R.int(0, 3), () => R.pick(['red', 'green', 'blue', 'new', 'old', 'x'])), active: R.chance(0.5) };
    if (R.chance(0.7)) o.addr = { city: R.pick(['Oslo', 'Lima', 'Rome', 'Baku', 'Kyiv']), zip: String(R.int(1000, 99999)) };
    return o;
  };
  const any = (d) => {
    const k = R.int(0, d > 1 ? 6 : 8);
    if (k === 0) return null;
    if (k === 1) return R.chance(0.5);
    if (k === 2) return num();
    if (k === 3) return word();
    if (k === 4) return num();
    if (k === 5) return word();
    if (k === 6) return R.chance(0.5) ? [] : {};
    if (k === 7) return list(R.int(0, 3), () => any(d + 1));
    const o = {};
    for (let i = R.int(0, 3); i > 0; i--) o[R.pick(KEYS)] = any(d + 1);
    return o;
  };
  return {
    num: () => num(),
    str: () => word(),
    astr: () => aword(),
    anum: () => list(R.int(0, 7), num),
    astrs: () => list(R.int(0, 6), word),
    arec: () => list(R.int(1, 5), rec),
    rec: () => rec(),
    doc: () => ({
      id: R.int(1, 999),
      title: aword(),
      items: list(R.int(0, 4), () => ({ sku: `${R.pick(['A', 'B', 'C'])}-${R.int(1, 99)}`, qty: R.int(0, 9), price: R.pick([0.5, 1.25, 2, 9.99, 10, 100.5, 3]) })),
      meta: { owner: aword(), tags: list(R.int(0, 3), () => R.pick(['red', 'green', 'blue'])), created: `20${R.int(10, 24)}-0${R.int(1, 9)}-${R.int(10, 28)}` },
      flags: list(R.int(0, 3), () => R.chance(0.5)),
      note: R.chance(0.4) ? null : aword(),
      ratio: R.pick([0.25, 0.5, 1.5, 2, 0]),
    }),
    amix: () => list(R.int(1, 6), () => any(0)),
    anest: () => list(R.int(1, 4), () => (R.chance(0.6) ? list(R.int(0, 3), () => (R.chance(0.3) ? list(R.int(0, 2), num) : num())) : num())),
    any: () => any(0),
    obj: () => {
      const o = {};
      for (let i = R.int(1, 5); i > 0; i--) o[R.pick(KEYS)] = R.chance(0.7) ? num() : any(1);
      return o;
    },
  };
}

function grammar(R) {
  const K = () => String(R.chance(0.8) ? R.int(-3, 12) : R.pick([0.5, 1.5, 2.5, 0.1, 10, 100, -1, 0, 0.25]));
  const P = () => String(R.int(1, 9)); // a positive integer
  const I = () => String(R.int(-3, 5)); // an index
  const W = () => JSON.stringify(R.pick(['a', 'e', 'an', 'x', 'B', ' ', ',', 'red', 'apple', 'na', '1', '-', 'é', '']));
  const NFIELD = () => R.pick(['.age', '.age', '.score', '(.tags | length)', '(.name | length)']);
  const SFIELD = () => R.pick(['.name', '.name', '.addr.city', '.tags[0]', '(.age | tostring)']);
  // number -> number
  const NN = (d = 0) => {
    const k = R.int(0, d > 1 ? 9 : 15);
    if (k === 0) return `. + ${K()}`;
    if (k === 1) return `. * ${K()}`;
    if (k === 2) return `. - ${K()}`;
    if (k === 3) return `. / ${P()}`;
    if (k === 4) return `. % ${P()}`;
    if (k === 5) return R.pick(['floor', 'ceil', 'round', 'fabs', 'abs', '-(.)', '. * .', 'sqrt | floor', 'tostring | length', '. / 3', '. * 0.1', '. / 7 | . * 7', '[., 1] | max', '[., 5] | min', 'tostring | tonumber']);
    if (k === 6) return `${K()} - .`;
    if (k === 7) return `(. + ${K()}) * ${K()}`;
    if (k === 8) return `${K()} * . + ${K()}`;
    if (k === 9) return `. as $v | $v * $v - ${K()}`;
    if (k === 10) return `if ${NP(d + 1)} then ${NN(d + 1)} else ${NN(d + 1)} end`;
    if (k === 11) return `${NN(d + 1)} | ${NN(d + 1)}`;
    if (k === 12) return `(${NN(d + 1)}) + (${NN(d + 1)})`;
    if (k === 13) return `if ${NP(d + 1)} then ${NN(d + 1)} elif ${NP(d + 1)} then ${K()} else . end`;
    if (k === 14) return `[., ${NN(d + 1)}] | add`;
    return `(${NN(d + 1)}) // ${K()}`;
  };
  // number -> boolean
  const NP = (d = 0) => {
    const k = R.int(0, d > 1 ? 5 : 8);
    if (k === 0) return `. > ${K()}`;
    if (k === 1) return `. <= ${K()}`;
    if (k === 2) return `. % 2 == 0`;
    if (k === 3) return `. == ${K()}`;
    if (k === 4) return `. != ${K()}`;
    if (k === 5) return `. >= ${K()} and . < ${K()}`;
    if (k === 6) return `(${NP(d + 1)}) or (${NP(d + 1)})`;
    if (k === 7) return `${NP(d + 1)} | not`;
    return `(${NN(d + 1)}) > ${K()}`;
  };
  // string -> string
  const SS = (d = 0) => {
    const k = R.int(0, d > 0 ? 11 : 15);
    if (k === 0) return R.pick(['ascii_upcase', 'ascii_downcase', 'tojson', '@base64', '@uri', '@html', '@sh', '@json', '@text', 'explode | reverse | implode', 'explode | map(. + 1) | implode', '. + .', '. * 2', '[., .] | join("-")', '@base64 | @base64d', 'tostring', 'split("") | sort | join("")', 'split("") | unique | add // ""', 'split(" ") | map(.[0:1]) | join("")', 'ascii_downcase | explode | map(select(. >= 97 and . <= 122)) | implode']);
    if (k === 1) return `.[${I()}:]`;
    if (k === 2) return `.[:${I()}]`;
    if (k === 3) return `.[${I()}:${I()}]`;
    if (k === 4) return `. + ${W()}`;
    if (k === 5) return `${W()} + .`;
    if (k === 6) return `ltrimstr(${W()})`;
    if (k === 7) return `rtrimstr(${W()})`;
    if (k === 8) return `split(${W()}) | join(${W()})`;
    if (k === 9) return `"<\\(.)>"`;
    if (k === 10) return `"\\(.)-\\(length)"`;
    if (k === 11) return `. * ${R.int(0, 3)}`;
    if (k === 12) return `${SS(d + 1)} | ${SS(d + 1)}`;
    if (k === 13) return `if ${SP()} then ${SS(d + 1)} else ${SS(d + 1)} end`;
    if (k === 14) return `[${SS(d + 1)}, ${SS(d + 1)}] | join(${W()})`;
    return `(${SS(d + 1)}) + (${SS(d + 1)})`;
  };
  // string -> boolean
  const SP = () => R.pick([`startswith(${W()})`, `endswith(${W()})`, `contains(${W()})`, `length > ${R.int(0, 6)}`, `. > ${W()}`, `. == ascii_downcase`, `(index(${W()}) != null)`, `length % 2 == 0`, `. <= ${W()}`, `(explode | length) < ${R.int(1, 6)}`]);
  // string -> number
  const SN = () => R.pick(['length', 'utf8bytelength', 'explode | length', 'explode | add // 0', `indices(${W()}) | length`, `split(${W()}) | length`, 'explode | max // 0', `(index(${W()}) // -1)`, 'tojson | length', '@base64 | length', `ltrimstr(${W()}) | length`, 'explode | map(. % 7) | add // 0']);
  // record -> boolean
  const RP = () => R.pick([`.age > ${R.int(5, 50)}`, `.age <= ${R.int(5, 50)}`, '.active', '.active | not', `.score != null`, `.score == null`, `(.score // 0) >= ${K()}`, `(.tags | length) > ${R.int(0, 2)}`, `.tags | index("${R.pick(['red', 'blue', 'new'])}")`, `has("addr")`, `.addr.city == "${R.pick(['Oslo', 'Rome'])}"`, `.name | ${SP()}`, `.age % 2 == 0 and .active`, `(.name | length) < ${R.int(2, 8)} or .age > 40`, `any(.tags[]; . == "${R.pick(['red', 'green', 'x'])}")`, `.addr != null and (.addr.zip | tonumber) > 50000`, `.name < "${R.pick(['c', 'm', 'D', 'z'])}"`, `[.age, .score] | all(. != null and . > 2)`]);
  // record -> anything small
  const RX = () => R.pick(['.name', '.age', '.score', '.tags', '.active', '.addr', '.addr.city', '.addr.zip', '.tags[0]', '.tags | length', '{name, age}', '[.name, .age]', '.name | ascii_upcase', '.age * 2', '.score // 0', '(.addr.city // "?")', '"\\(.name):\\(.age)"', '.tags | join("+")', '{(.name): .age}', '.age + (.score // 0)', 'keys', 'to_entries | length', '.tags | sort', 'del(.tags, .addr)', '.missing', '.addr | keys?', '[.[]] | length', 'has("addr")', '.name | length']);
  return { K, P, I, W, NN, NP, SS, SP, SN, RP, RX, NFIELD, SFIELD };
}

// The stages. in/out are the type of `.` before and after; t is the topic (a generated group prefers its topic).
function stages(R, G) {
  const { K, P, I, W, NN, NP, SS, SP, SN, RP, RX, NFIELD, SFIELD } = G;
  const S = [];
  const add = (t, i, o, g) => S.push({ t, in: i, out: o, g });
  const fmt = () => R.pick(['@text', '@json', '@html', '@uri', '@csv', '@tsv', '@sh', '@base64']);
  // numbers
  add('arith', 'num', 'num', () => NN());
  add('arith', 'num', 'num', () => `${NN()} | ${NN()}`);
  add('arith', 'num', 'any', () => NP());
  add('arith', 'num', 'any', () => `[., ${NN()}, (${NN()})]`);
  add('arith', 'num', 'any', () => `[${NN()}, ${NN()}] | sort`);
  add('arith', 'num', 'any', () => `{a: ., b: (${NN()})} | .a + .b, .a * .b`);
  add('arith', 'num', 'anum', () => `[range(${R.int(0, 6)})] | map(. + ${K()})`);
  add('arith', 'num', 'anum', () => `[., . + 1, . * 2, . - ${K()}]`);
  add('arith', 'num', 'anum', () => `. as $n | [range(${R.int(1, 5)}) | . * $n]`);
  add('arith', 'num', 'str', () => R.pick(['tostring', 'tojson', '@text', '"n=\\(.)"', 'tostring + "!"', '[., .] | join("/")', '@json', 'tostring | . * 2']));
  add('arith', 'anum', 'num', () => R.pick(['add', 'add // 0', 'length', 'min', 'max', 'first', 'last', '.[0]', '.[-1]', `.[${I()}]`, 'add / length', '(add // 0) / (length + 1)', 'map(. * .) | add', '[.[] | select(. > 0)] | length', 'max - min', 'sort | .[length / 2 | floor]', 'map(floor) | unique | length', `nth(${R.int(0, 3)})`, 'reduce .[] as $x (0; . + $x)', 'reduce .[] as $x (1; . * $x)', 'reduce .[] as $x (0; if $x > . then $x else . end)']));
  add('arith', 'anum', 'anum', () => `map(${NN()})`);
  add('arith', 'anum', 'anum', () => `[.[] | ${NN()}]`);
  add('arith', 'anum', 'anum', () => `map(select(${NP()}))`);
  add('arith', 'anum', 'anum', () => `[.[] | select(${NP()}) | ${NN()}]`);
  add('arith', 'anum', 'any', () => `map(${NP()})`);
  add('arith', 'anum', 'any', () => R.pick([`. as $a | map(. - ($a | add / length))`, 'map(. / 3)', 'map(. * 0.1)', 'map(1 / .)', 'map(. % 3)', 'map(tostring)', 'map(-.)', '[.[] | . / (. - 1)]', 'map(. * 1e10)', 'map(. / 1e7)', 'map(. * . * . * 1000000)', 'map(sqrt)', 'map(. + 0.1)', 'map(. * 1.1)', 'map(. / 7)', 'map(. % 2.5)', 'map(floor), map(ceil), map(round)']));
  // strings
  add('string', 'str', 'str', () => SS());
  add('string', 'str', 'str', () => `${SS()} | ${SS()}`);
  add('string', 'str', 'num', () => SN());
  add('string', 'str', 'any', () => SP());
  add('string', 'str', 'astr', () => R.pick([`split(${W()})`, 'split("")', 'split(" ")', '[., ascii_upcase, ascii_downcase]', `[., ${SS()}]`, 'explode | map([.] | implode)', '[.[0:1], .[1:]]', `split(${W()}) | map(select(length > 0))`, '[limit(3; splits("[aeiou]"))]', 'split(", ")']));
  add('string', 'str', 'anum', () => R.pick(['explode', `indices(${W()})`, '[length, utf8bytelength]', 'explode | map(. % 10)', 'split("") | map(length)', '[explode[] | select(. > 100)]']));
  add('string', 'str', 'any', () => R.pick([`[${SN()}, ${SN()}]`, `{s: ., n: (${SN()})}`, `[., ${SS()}] | unique`, `${SS()} | [., length]`, `try (${SS()} | tonumber) catch "nan"`, `test(${W()})`, `[match(${W()}; "g").offset]`, '. as $s | [range(length)] | map($s[.:. + 1])', `(${SS()}) == (${SS()})`, `[${SP()}, ${SP()}]`, `ascii_downcase | [scan("[a-z]+")]`, 'tojson | fromjson', '[., tojson, (tojson | tojson)] | map(length)']));
  add('string', 'astr', 'astr', () => `map(${SS()})`);
  add('string', 'astr', 'astr', () => `map(select(${SP()}))`);
  add('string', 'astr', 'astr', () => R.pick(['sort', 'unique', 'reverse', 'sort_by(length)', 'sort_by(ascii_downcase)', 'map(ascii_upcase)', `.[${I()}:]`, 'map(.[0:2])', `. + [${W()}]`, `. - [${W()}]`, 'sort_by(length, .)', 'unique_by(length)', 'map(select(length > 2))', 'unique_by(.[0:1])', 'map(. + "!")', 'sort | reverse', '[.[] | select(. != "")]', 'map(split(" ")[0] // "")']));
  add('string', 'astr', 'anum', () => `map(${SN()})`);
  add('string', 'astr', 'str', () => R.pick([`join(${W()})`, 'join("")', 'add // ""', 'first // ""', 'last // ""', 'map(.[0:1]) | join("")', 'sort | join(",")', '.[0] // "none"', 'max // ""', 'min // ""', 'map(length | tostring) | join("+")', '@csv', '@tsv', '@sh', 'tojson', 'map(ascii_upcase) | join(" ")', 'max_by(length) // ""', 'min_by(length) // ""']));
  add('string', 'astr', 'any', () => R.pick(['group_by(length)', 'map(length) | add', 'group_by(.[0:1]) | map({(.[0][0:1]): length}) | add', 'map({(.): length}) | add', 'to_entries | map("\\(.key)=\\(.value)")', `index(${W()})`, `map(${SP()})`, `any(${SP()})`, `all(${SP()})`, 'map(explode | length) == map(length)', 'map(utf8bytelength - length)', 'length, (unique | length)', '[.[] | ascii_downcase] | sort == (sort | map(ascii_downcase))', 'map(select(test("^[a-z]+$")))', `map(sub(${W()}; "_"))`, 'sort_by(explode | add // 0)', 'map([., length])', 'map(. as $w | {$w})', 'indices("fig")', `contains([${W()}])`, 'map(ascii_downcase) | unique | length', 'transpose?', '[.[] | split("")] | add // [] | unique | length']));
  // arrays of numbers
  add('array', 'anum', 'anum', () => R.pick(['sort', 'reverse', 'unique', `.[${I()}:]`, `.[:${I()}]`, `.[${I()}:${I()}]`, `. + [${K()}]`, `[${K()}] + .`, `. - [${K()}, ${K()}]`, `[limit(${R.int(0, 4)}; .[])]`, 'sort | reverse', `del(.[${I()}])`, `del(.[${I()}, ${I()}])`, 'to_entries | map(.value + .key)', '[foreach .[] as $x (0; . + $x)]', '. + .', 'map(., .)', '[.[] | select(. != null)]', `.[${I()}] = ${K()}`, `.[${R.int(0, 9)}] = ${K()}`, 'flatten', '[.[1:][], .[0]] | map(values)', 'sort_by(-.)', 'sort_by(. % 3)', 'sort_by(. % 3, .)', 'unique_by(. % 4)', '[range(length)] as $i | [$i[] as $j | .[$j] * $j]', '. as $a | [range(length - 1; -1; -1)] | map($a[.])', 'del(.[] | select(. < 2))', `map(select(. != ${K()}))`, `[.[] | ., ${K()}] | .[:6]`, '.[1:] + .[:1]', 'to_entries | map(select(.key % 2 == 0) | .value)', `. + [range(${R.int(0, 3)})]`, 'map_values(. + 1)', `map_values(select(. > ${K()}))`, '[.[] as $x | $x, -$x] | unique']));
  add('array', 'anum', 'any', () => R.pick(['group_by(. % 2)', 'group_by(. > 5)', 'group_by(. % 3) | map(add)', '[min, max, add, length]', '{min: min, max: max, sum: add, n: length}', 'tostring', 'tojson', '@csv', '@tsv', '@sh', 'join(",")', 'join(" + ")', 'any', 'all', `any(. > ${K()})`, `all(. > ${K()})`, `indices(${K()})`, `index(${K()})`, `rindex(${K()})`, `contains([${K()}])`, `inside([${K()}, ${K()}, ${K()}, 1, 2, 3])`, 'to_entries', 'map([., . * 2])', 'map([., . * 2]) | transpose', 'map({v: .})', '[paths]', '[tostream]', 'map(tostring) | join("")', 'length as $n | if $n == 0 then "empty" else add / $n end', '. as $a | reduce range(length) as $i ({}; .["i\\($i)"] = $a[$i])', 'map(. > 3) | [index(true), rindex(true)]', '[.[:2], .[2:]]', '[first, last]', 'map(type) | unique', '. == sort', '(. | sort) == (reverse | sort)', '[.[] | [., . % 2 == 0]]', 'map(if . > 5 then "big" elif . > 0 then "small" else "neg" end)', 'map(select(. > 2)) | length > 2', '[limit(3; .[] | select(. > 1))]', 'first(.[] | select(. > 4)) // "none"', '[.[] | tostring] | sort', 'sort | map(tostring) | sort', 'min_by(. % 5), max_by(. % 5)', '. as $a | [range(0; length; 2)] | map($a[.])', 'has(0), has(3), has(-1)', '[.[0], .[1], .[99]]', '[.[-1], .[-2], .[-99]]', 'map(. as $x | [$x, ($x | floor), ($x | -.)])', 'combinations?', '[.[] | tojson] | join(";")', '. as $a | [$a | to_entries[] | select(.value == ($a | max)) | .key]', 'flatten(1) == .', 'unique | length == length']));
  add('array', 'anest', 'any', () => R.pick(['flatten', 'flatten(1)', 'map(length?)', '[.[] | arrays | add]', '[.. | numbers]', '[.. | numbers] | add', 'map(arrays | length)', '[paths]', '[paths | length] | max // 0', '[tostream]', 'fromstream(tostream)', 'flatten | unique', 'map(if type == "array" then length else . end)', 'map(type)', '[.[] | arrays | .[0]]', '[.[] | numbers]', 'map(arrays) | add', 'map([.] | flatten | add)', 'walk(if type == "number" then . + 1 else . end)', 'walk(if type == "array" then reverse else . end)', 'walk(if type == "array" then sort else . end)', '[leaf_paths?] | length', '[paths(type == "number")]', 'map(select(type == "number")) | add', 'map(arrays | first)', '[.[] | arrays | last]', 'map(flatten?)', 'sort', 'unique', 'group_by(type) | map(length)', 'min, max', 'transpose?', 'map(arrays) | transpose', '[.[][]?]', '[.[] | .[]?]', '.[0][0]?', '[.[] | .[1]?]', '[..] | length', 'tojson | length', 'flatten | map(. * 2) | add', '[.. | arrays | length]', 'del(.. | numbers | select(. > 5))', '[.. | select(type == "array" and length == 0)] | length', 'reduce (.. | numbers) as $n (0; . + $n)', 'map(tojson)', 'map(tostring) | join("|")', '(.. | numbers) |= . * 2', '[.[] | arrays] | map(add // 0) | sort', 'flatten(1) | map(type) | unique', 'getpath([0, 0])?', 'path(..) | length', '[path(.. | numbers)] | length']));
  // arrays of records
  add('select', 'arec', 'arec', () => `map(select(${RP()}))`);
  add('select', 'arec', 'arec', () => `[.[] | select(${RP()})]`);
  add('select', 'arec', 'arec', () => `map(select(${RP()})) | map(select(${RP()}))`);
  add('select', 'arec', 'arec', () => `map(select((${RP()}) or (${RP()})))`);
  add('select', 'arec', 'arec', () => `map(select((${RP()}) | not))`);
  add('select', 'arec', 'any', () => `map(${RX()})`);
  add('select', 'arec', 'any', () => `[.[] | select(${RP()}) | ${RX()}]`);
  add('select', 'arec', 'any', () => `map(select(${RP()}) | ${RX()})`);
  add('select', 'arec', 'any', () => `first(.[] | select(${RP()})) | ${RX()}`);
  add('select', 'arec', 'any', () => `[.[] | select(${RP()})] | length`);
  add('select', 'arec', 'any', () => `any(${RP()}), all(${RP()})`);
  add('select', 'arec', 'any', () => `map(if ${RP()} then ${RX()} else ${RX()} end)`);
  add('select', 'arec', 'any', () => `[.[] | {name, ok: (${RP()})}]`);
  add('select', 'arec', 'any', () => `map(select(${RP()}) | .name) | join(", ")`);
  add('select', 'arec', 'anum', () => R.pick(['map(.age)', '[.[].age]', 'map(.tags | length)', 'map(.score // 0)', 'map(.age * 2)', 'map(.name | length)', '[.[] | select(.active) | .age]', 'map(.age + (.score // 0))', 'map(.age % 7)']));
  add('select', 'arec', 'astr', () => R.pick(['map(.name)', '[.[].tags[]]', '[.[] | .addr.city // empty]', 'map(.name | ascii_upcase)', 'map(.tags | join("+"))', 'map("\\(.name) (\\(.age))")', 'map(.addr.zip // "none")', 'map(.tags[0] // "untagged")', '[.[] | select(.active) | .name]', 'map(.name) | unique']));
  add('select', 'arec', 'rec', () => R.pick(['.[0]', '.[-1]', 'first', 'last', 'max_by(.age)', 'min_by(.age)', 'max_by(.score // 0)', 'min_by(.name)', 'max_by(.tags | length)', `.[${R.int(0, 2)}] // {"name": "none", "age": 0, "tags": [], "active": false, "score": null}`, 'sort_by(.age) | .[0]']));
  add('select', 'rec', 'any', () => RX());
  add('select', 'rec', 'any', () => RP());
  add('select', 'rec', 'any', () => `[${RX()}, ${RX()}]`);
  add('select', 'rec', 'any', () => `{a: (${RX()}), b: (${RX()})}`);
  add('select', 'rec', 'any', () => `if ${RP()} then ${RX()} else ${RX()} end`);
  add('select', 'rec', 'str', () => SFIELD());
  add('select', 'rec', 'num', () => R.pick(['.age', '.age', '.tags | length', '.name | length', '.score // 0', 'length', 'keys | length']));
  // sorting and grouping
  add('sort', 'arec', 'arec', () => R.pick(['sort_by(.age)', 'sort_by(.name)', 'sort_by(-.age)', 'sort_by(.score)', 'sort_by(.active, .age)', 'sort_by(.tags | length)', 'sort_by(.name | ascii_downcase)', 'sort_by(.addr.city)', 'sort_by(.age) | reverse', 'unique_by(.active)', 'unique_by(.age % 3)', 'unique_by(.tags | length)', 'sort_by(.score // -1, .name)', 'sort_by([.active, -.age])', 'sort', 'reverse', 'sort_by(.name | length, .name)', 'unique_by(.addr.city)', 'sort_by(.tags)', 'sort_by(.addr)', 'unique_by(.name[0:1])', 'sort_by(.age % 10, .name)']));
  add('sort', 'arec', 'any', () => R.pick(['group_by(.active) | map(length)', 'group_by(.active) | map(map(.name))', 'group_by(.age > 30) | map({n: length, avg: (map(.age) | add / length)})', 'group_by(.addr.city) | map({city: .[0].addr.city, names: map(.name)})', 'group_by(.tags | length) | map([.[0].tags | length, length])', 'map(.tags[]) | group_by(.) | map({(.[0]): length}) | add', 'group_by(.score == null) | map(map(.age) | add)', 'sort_by(.age) | map(.name)', 'sort_by(.name) | map(.age)', 'min_by(.age).name, max_by(.age).name', '[min_by(.score), max_by(.score)] | map(.name)', 'map(.age) | sort | [first, last]', 'map(.name) | sort', 'map(.name) | sort_by(length)', 'map(.score) | sort', 'map(.score) | unique', 'map(.tags) | sort', 'map(.tags) | unique', 'map(.addr) | sort | map(.city?)', 'map(.active) | sort', 'map([.active, .age]) | sort', 'map({age, name}) | sort', 'map({name, age}) | sort | map(.name)', 'group_by(.age % 2) | map(sort_by(.name) | map(.name))', 'unique_by(.active) | map(.name)', 'map(.tags | sort) | sort | unique', 'map(.age) | group_by(. % 5) | map(length)', 'sort_by(.age) == sort_by(.age, .name)', 'map(.tags | length) | [min, max]', 'to_entries | sort_by(.value.age) | map(.key)', 'sort_by(.score, .age) | map([.score, .age])', 'map(.name) | sort == (sort_by(.name) | map(.name))', 'group_by(.name[0:1] | ascii_downcase) | map(length)', 'map(keys) | add | unique', 'map(keys_unsorted) | unique | length', 'map(to_entries | map(.key)) | first', '[.[] | .tags | length] | sort | reverse', 'map(.addr.zip // "0" | tonumber) | sort', 'map(.name | explode | add // 0) | sort']));
  add('sort', 'amix', 'any', () => R.pick(['sort', 'unique', 'sort | map(type)', 'group_by(type) | map(length)', 'map(type) | unique', 'min, max', 'sort | first, last', 'sort_by(type)', 'sort_by(tostring)', 'sort_by(tojson | length)', 'unique_by(type) | map(type)', 'map(tojson) | sort', '[.[] | scalars] | sort', '[.[] | select(type == "number")] | sort', '[.[] | strings] | sort | join(",")', 'sort == (sort | sort)', 'sort | reverse | sort == sort', 'map(. == null)', 'map([.] | sort | .[0]) == .', 'group_by(type) | map(.[0] | type)', 'sort | tojson', 'reverse | unique == unique', 'map(type) | group_by(.) | map([.[0], length])', '. as $a | [range(length)] | sort_by($a[.]) ', 'map(try length catch -1) | sort', 'sort_by(type, tojson)', 'max_by(tojson | length)', 'min_by(type)', '[.[] | numbers, strings] | sort', 'map(select(type != "object" and type != "array")) | unique']));
  // objects
  add('object', 'obj', 'obj', () => R.pick(['with_entries(.value |= tostring)', 'with_entries(.key |= ascii_upcase)', 'with_entries(select(.value != null))', 'map_values(tostring)', 'map_values(type)', 'to_entries | from_entries', 'to_entries | sort_by(.key) | from_entries', 'to_entries | reverse | from_entries', `. + {"zz": ${K()}}`, `{"zz": ${K()}} + .`, `del(.${R.pick(['a', 'b', 'x', 'name'])})`, `.${R.pick(['a', 'b', 'c', 'new'])} = ${K()}`, 'with_entries(.key |= "k_" + .)', 'with_entries(.value = (.key | length))', 'del(.[keys[0]])', '. * {"a": {"deep": 1}}', 'to_entries | map(select(.key | length == 1)) | from_entries', '. as $o | reduce keys[] as $k ({}; .[$k] = ($o[$k] | type))', 'with_entries(select(.value | type == "number"))', 'map_values(select(type == "number"))', 'to_entries | map({(.key): .value}) | add // {}', '[to_entries[] | {key: .value | tostring, value: .key}] | from_entries', 'keys as $k | . as $o | [$k[] | {(.): $o[.]}] | add // {}', 'with_entries(.value |= [.])', 'delpaths([paths(type == "number" and . < 0)])', '. + . ', '. * .', '.c //= "dflt"', '.a |= (. // 0)', 'del(.a, .b)', 'to_entries | map(select(.value | type != "null")) | from_entries', 'reduce to_entries[] as $e ({}; .[$e.key | ascii_downcase] = $e.value)']));
  add('object', 'obj', 'any', () => R.pick(['keys', 'keys_unsorted', 'length', 'to_entries', '[.[]]', 'map(type)', 'map(tostring)', 'to_entries | map(.key)', 'to_entries | map(.value)', 'has("a"), has("zz")', '[.a, .b, .c, .name]', '.a // .b // .c // "none"', 'tojson', 'tostring', 'tojson | fromjson == .', '[paths]', '[tostream]', 'fromstream(tostream)', '[.[] | numbers] | add', 'keys | join(",")', 'keys | map(length)', 'to_entries | map("\\(.key)=\\(.value | tojson)") | join("&")', 'with_entries(.value |= type) | [.[]] | unique', '[.. | scalars]', '[.. | numbers] | add', 'map_values(numbers) | add', 'to_entries | max_by(.key) | .key', 'to_entries | min_by(.value | tojson) | .key', 'keys == (keys_unsorted | sort)', 'keys_unsorted == (to_entries | map(.key))', '[keys[] as $k | {($k): .[$k]}] | add == .', 'any, all', 'add?', 'to_entries | group_by(.value | type) | map(map(.key))', 'map(. == null)', '[.[] | select(type == "number")] | sort', 'to_entries | map(select(.value | type == "number") | .value) | add // 0', '. as $o | keys | map($o[.] | tojson | length)', '[.[] | tojson] | join(",")', 'keys | map(ascii_upcase) | unique', '[has("a", "b", "c")]', 'del(.[]) ', 'to_entries | length == length', '[.[] | type] | group_by(.) | map({(.[0]): length}) | add', '. == (to_entries | from_entries)', 'tojson | length', '@text | length', '[.[] | arrays | length]', '[.[] | objects | keys]', '.["key one"] // "missing"', '."é" // "missing"', 'with_entries(.value |= tojson) | map_values(length)', 'pick(.a, .b)?', '{a, b}', '{a, "key one", zz: 1}', 'to_entries | map(.key | explode | add) | sort', '[leaf_paths?]']));
  add('object', 'doc', 'any', () => R.pick(['.items | map(.qty * .price) | add // 0', '.items | map(.sku)', '.items | length', '{id, title}', '.meta.tags', '.meta | keys', '[.items[] | select(.qty > 3) | .sku]', '.items | map(.price) | max // 0', '.items | sort_by(.price) | map(.sku)', '.items | group_by(.sku[0:1]) | map({k: .[0].sku[0:1], n: length})', '.flags | any, all', '.note // "no note"', '.meta.created | split("-") | map(tonumber)', '.meta.created[0:4] | tonumber', '[.id, .ratio, (.items | length)] | add', '.items | map({(.sku): .qty}) | add // {}', '.items | map(select(.price >= 2)) | length', '.title | ascii_upcase', '[.title, .meta.owner] | join(" / ")', '.items[0].price // -1', '.items[-1].sku // "none"', '.meta.tags | index("red")', '.meta | to_entries | map(.key)', '[paths(type == "number")] | length', '[.. | numbers] | add', '[.. | strings] | length', '[.. | booleans] | length', 'del(.items, .meta)', 'to_entries | map(.key)', 'with_entries(select(.value | type == "number"))', '.items |= map(.qty)', '.items[] |= (.total = .qty * .price) | .items | map(.total)', '.items |= sort_by(-.qty) | .items[0].sku // null', '.meta.tags |= unique | .meta.tags', '.ratio * .id | floor', 'if .note then .note | length else 0 end', '.items | map(.qty) | [min, max]', '.items | map(.price * 100 | round)', '.items | map("\\(.sku)x\\(.qty)") | join(",")', '.items | to_entries | map({i: .key, sku: .value.sku})', '.flags | map(not)', '.flags | map(if . then 1 else 0 end) | add // 0', '{title, n: (.items | length), owner: .meta.owner}', '.meta.owner as $o | .items | map({sku, $o}) | .[0]', '.items | [.[] | select(.qty == 0)] | length', '[.items[].qty] | add as $t | {total: ($t // 0)}', '.items | map(.price) | sort | reverse | .[0:2]', 'getpath(["meta", "tags", 0])', 'getpath(["items", 0, "sku"])', '[paths | select(length == 3)] | length', '[path(.items[].sku)]', 'path(.meta.tags[0])', 'del(.items[0]) | .items | length', 'del(.items[] | select(.qty < 5)) | .items | map(.sku)', '.items | map(.price | tostring) | join(" ")', '.items | map(.price) | add // 0 | . * 100 | round / 100', '.items | map(.price * .qty) | map(. * 100 | round / 100)', 'tojson | length', '.meta.created | test("^\\\\d{4}-\\\\d{2}-\\\\d{2}$")', '.meta.created | capture("(?<y>\\\\d+)-(?<m>\\\\d+)-(?<d>\\\\d+)")', '.meta.created | [scan("\\\\d+")] | map(tonumber) | add', '.title | gsub("[aeiou]"; "*")', '.items | map(.sku | sub("-"; "/"))', '.items | map(.sku | split("-") | .[1] | tonumber) | add // 0', 'walk(if type == "number" then . + 1 else . end) | .id', 'walk(if type == "array" then length else . end)', '[tostream | select(length == 2) | .[0] | length] | max', 'to_entries | map(select(.value | type == "array") | .key)', '.items | map(has("sku")) | all', '.items | map(keys) | add // [] | unique', '[.items[] | [.sku, .qty, .price]] | map(@csv)', '.items | map([.sku, .qty] | @tsv) | join("\\n")', '.meta | [.owner, .created] | @sh', '@json | length', '.items[0] // {} | @text', '.items | map(.sku | @base64)', '.title | @uri', '[.title, .note] | @csv', '[.id, .title] | @html']));
  // paths, streams and assignment
  add('path', 'any', 'any', () => R.pick(['[paths]', '[paths | length]', '[paths(type == "number")]', '[paths(type == "string")] | length', '[path(..)] | length', '[tostream]', 'fromstream(tostream)', '[tostream] | length', '[.. | scalars]', '[.. | numbers]', '[.. | strings]', '[..] | length', '[.. | type] | unique', 'tojson | fromjson', 'tojson | length', 'walk(if type == "number" then . + 1 else . end)', 'walk(if type == "string" then ascii_upcase else . end)', 'walk(if type == "array" then sort else . end)', 'walk(if type == "object" then del(.a) else . end)', 'walk(if type == "array" then length else . end)', 'walk(if type == "null" then 0 else . end)', '[paths] | map(map(tostring) | join("."))', '. as $d | [paths(scalars)] | map(. as $p | $d | getpath($p))', '. as $d | reduce paths(scalars) as $p (null; setpath($p; $d | getpath($p)))', '[paths(scalars)] as $ps | delpaths($ps)', 'reduce (tostream | select(length == 2)) as [$p, $v] (null; setpath($p; $v))', '[tostream | select(length == 2) | .[1]]', '[tostream | select(length == 1)] | length', '[tostream | .[0] | length] | max', 'getpath(["a"])?', 'getpath([0])?', 'getpath(["a", 0, "b"])?', 'try getpath(["a", "b"]) catch .', 'try setpath(["a"]; 1) catch .', 'try setpath([0]; 1) catch .', 'try setpath(["a", "b"]; 1) catch .', 'try setpath([1, "x"]; 1) catch .', 'try delpaths([["a"]]) catch .', 'try delpaths([[0]]) catch .', 'try del(.a) catch .', 'try del(.[0]) catch .', 'try del(.[0], .[1]) catch .', 'try del(..) catch .', 'del(.. | select(. == null))?', 'del(.. | numbers)?', '[paths(type == "array")]', '[paths(type == "object")]', '[paths | select(length > 1)]', '[paths | .[-1]] | map(type) | unique', 'path(..) | select(length == 1)', '[path(.[]?)]', '[path(.. | select(type == "boolean"))]', 'try path(.a) catch .', 'try path(.[0]) catch .', 'try [path(.[]?[]?)] catch .', '[.. | select(type == "array") | length]', '[.. | objects | keys[]] | unique', '(.. | numbers) |= . + 1', '(.. | strings) |= length', '(.. | arrays) |= length', 'try ((.. | scalars) |= tostring) catch .', '[1 | truncate_stream(.)]?', '. as $d | [1 | truncate_stream($d | tostream)]', '. as $d | [fromstream(1 | truncate_stream($d | tostream))]', '[limit(5; tostream)]', '[limit(4; paths)]', 'first(paths) // "none"', '[paths] | length == ([..] | length - 1)', '[tostream] | map(length) | unique', 'pick(.a)?', 'pick(.[0])?', 'try pick(.a.b) catch .', 'to_entries? // "no entries"', '[leaf_paths?]', '[paths(..)] | length', 'any(paths; length > 2)', '[paths] | sort == ([paths] | unique)', '[paths] | map(length) | add // 0', 'isempty(paths)', '[getpath(paths)] | length', '[getpath(paths(scalars))]']));
  add('assign', 'anum', 'anum', () => R.pick([`.[${I()}] = ${K()}`, `.[${I()}] |= . + ${K()}`, `.[] += ${K()}`, `.[] *= ${K()}`, `.[] |= ${NN()}`, `(.[] | select(${NP()})) |= ${NN()}`, `(.[] | select(${NP()})) = ${K()}`, `.[${I()}:] = [${K()}]`, `.[:${I()}] |= map(. * 2)`, `.[${I()}:${I()}] = []`, '.[0] += 1 | .[0] += 1', `.[] -= ${K()}`, `.[] /= ${P()}`, `.[] %= ${P()}`, `.[0] //= ${K()}`, `.[${R.int(0, 8)}] //= ${K()}`, `.[length] = ${K()}`, 'first |= . * 2', 'last |= . * 2', `.[1:] |= reverse`, `.[] |= (if ${NP()} then empty else . end)`, `map_values(${NN()})`, `.[${I()}, ${I()}] = ${K()}`, `to_entries | map(.value += .key) | map(.value)`, `. |= sort | .[0] = ${K()}`, `.[${R.int(-9, -4)}] = 1`, `.[2] = .[0]`, '.[0] = (.[1] // 0) + (.[2] // 0)', 'reduce range(length) as $i (.; .[$i] += $i)', `.[1.5] = ${K()}`, `.[${R.int(3, 6)}] |= (. // 0) + 1`]));
  add('assign', 'rec', 'rec', () => R.pick([`.age += ${K()}`, `.age |= . * ${K()}`, `.name |= ${SS(1)}`, '.tags += ["new"]', '.tags |= sort', '.tags |= map(ascii_upcase)', '.tags[0] = "first"', '.tags |= unique', '.score //= 0', '.addr.city = "Bern"', '.addr.zip |= tonumber?', '.addr //= {"city": "none"}', '.active |= not', 'del(.addr)', 'del(.tags[0])', 'del(.score, .active)', `.extra = ${K()}`, '.tags |= length', '.name = .name + "!"', `.age = if .age > 30 then "old" else "young" end`, '. + {age: 0}', '{name, age} + .', '.addr.city |= ascii_upcase', '.tags[] |= ascii_upcase', '.tags |= map(select(. != "red"))', '(.tags[] | select(. == "x")) = "y"', '.score |= (. // 1) * 2', '.[] |= tostring?', 'with_entries(.value |= (numbers |= . + 1))', '.addr |= (. // {}) + {"country": "?"}', '.tags += .tags', '.age -= 1 | .age *= 2 | .age %= 7', '.n = (.tags | length) | .m = .n * 2', '.name |= length | .age += .name', '.tags = (.tags | map({(.): true}) | add // {})', 'to_entries |= map(select(.key != "tags"))?', '.addr.zip[0:2] = "99"', '.name[0:1] |= ascii_upcase', '.tags[5] = "far"', '.tags[-1] = "last"', '.x.y.z = 1', '.x[2].y = 1', '.active = (.age > 18 and .active)']));
  add('assign', 'arec', 'arec', () => R.pick([`map(.age += ${K()})`, `.[].age |= ${NN(1)}`, `.[0].name = "first"`, `(.[] | select(${RP()}) | .age) |= . + 100`, `(.[] | select(${RP()})).tags += ["hit"]`, `map(select(${RP()}) |= . + {flag: true})`, '.[] |= del(.addr)', '.[] |= {name, age}', 'map(.tags |= length)', 'map(.score //= 0)', `del(.[] | select(${RP()}))`, 'del(.[0])', 'del(.[].tags)', 'del(.[].addr.zip)', '.[].tags[0] |= (. // "none")', '.[-1].age = 0', '. |= sort_by(.age)', '.[1:] |= map(.name)', '.[] += {seen: true}', 'map(.name |= ascii_upcase) | map(.name |= .[0:3])', 'to_entries | map(.value.i = .key) | map(.value)', '.[].addr.city |= (. // "unknown")', '(.[].score | select(. == null)) = -1', '.[].active |= not', '[.[] | .age] as $ages | map(.rank = (.age as $a | $ages | map(select(. < $a)) | length))', 'map(.tags |= join(","))', '.[length] = {"name": "extra"}', '.[0] = .[-1]', 'map(. * {addr: {zip: "00000"}})', 'map(del(.[] | select(. == null)))?', `(.[] | .age | select(. > ${R.int(10, 40)})) |= 0`, 'reduce range(length) as $i (.; .[$i].idx = $i)']));
  // reduce, foreach
  add('reduce', 'anum', 'any', () => R.pick([`reduce .[] as $x (0; . + $x)`, `reduce .[] as $x (${K()}; . * 2 + $x)`, `reduce .[] as $x ([]; . + [$x * ${K()}])`, `reduce .[] as $x ([]; [$x] + .)`, `reduce .[] as $x ({}; .[$x | tostring] += 1)`, `reduce .[] as $x (null; if . == null or $x > . then $x else . end)`, `reduce .[] as $x ({"sum": 0, "n": 0}; .sum += $x | .n += 1)`, `reduce .[] as $x (""; . + ($x | tostring))`, `reduce .[] as $x ([]; if $x % 2 == 0 then . + [$x] else . end)`, `reduce .[] as $x (0; if ${NP()} then . + $x else . - 1 end)`, `reduce .[] as $x ([0, 0]; [.[1], .[0] + $x])`, `reduce .[] as $x (0; ($x | ${NN()}) + .)`, `[foreach .[] as $x (0; . + $x)]`, `[foreach .[] as $x (0; . + $x; [$x, .])]`, `[foreach .[] as $x (1; . * ($x | if . == 0 then 1 else . end); . % 1000)]`, `[foreach .[] as $x ([]; . + [$x]; length)]`, `[foreach .[] as $x (0; $x - .; select(. > 0))]`, `[foreach .[] as $x ({"prev": null}; {"prev": $x, "d": ($x - (.prev // $x))}; .d)]`, `[foreach .[] as $x (0; . + 1; select(. % 2 == 1) | $x)]`, `[foreach range(length) as $i (.; .[$i] += $i; .[$i])]`, `. as $a | reduce range(length) as $i (0; . + $a[$i] * $i)`, `. as $a | [foreach range(length) as $i (0; . + $a[$i]; . / ($i + 1))]`, `reduce .[] as $x (0; . + 1) == length`, `[limit(${R.int(1, 4)}; foreach .[] as $x (0; . + $x))]`, `first(foreach .[] as $x (0; . + $x; select(. > ${R.int(5, 40)}))) // "never"`, `reduce (.[] | select(${NP()})) as $x (0; . + $x)`, `reduce (.[] | ${NN()}) as $x ([]; . + [$x]) | length`, `reduce .[] as $x ([]; if length > 0 and .[-1] == $x then . else . + [$x] end)`, `reduce .[] as $x ({}; .[if $x > 5 then "hi" else "lo" end] += [$x])`, `reduce .[] as $x ({"min": null, "max": null}; .min = ([.min, $x] | map(values) | min) | .max = ([.max, $x] | max))`, `[foreach .[] as $x (0; if $x < 0 then 0 else . + $x end)]`, `[label $out | foreach .[] as $x (0; . + $x; if . > ${R.int(5, 30)} then ., break $out else . end)]`, `reduce .[] as $x (0; . + $x) as $s | map(. / (if $s == 0 then 1 else $s end))`, `reduce range(${R.int(0, 5)}) as $i (.; . + [length])`, `[foreach .[] as $x (0; . + $x; .)] | last // 0`, `reduce .[] as [$a] (0; . + 1)?`, `try (reduce .[] as $x (0; if $x < 0 then error("neg \\($x)") else . + $x end)) catch .`, `reduce .[] as $x ([]; . + [try (if $x > 5 then error("big") else $x end) catch "c"])`]));
  add('reduce', 'arec', 'any', () => R.pick([`reduce .[] as $r (0; . + $r.age)`, `reduce .[] as $r ({}; .[$r.name] = $r.age)`, `reduce .[] as $r ({}; .[$r.active | tostring] += [$r.name])`, `reduce .[] as {name: $n, age: $a} ([]; . + ["\\($n):\\($a)"])`, `reduce .[] as {tags: $t} ([]; . + $t) | unique`, `reduce .[] as $r ({"n": 0, "tags": 0}; .n += 1 | .tags += ($r.tags | length))`, `[foreach .[] as $r (0; . + $r.age; {name: $r.name, running: .})]`, `[foreach .[] as {age: $a} (0; . + $a)]`, `reduce .[] as $r (null; if . == null or $r.age > .age then $r else . end) | .name`, `reduce (.[] | select(${RP()})) as $r ([]; . + [$r.name])`, `reduce .[].tags[] as $t ({}; .[$t] += 1)`, `reduce .[] as $r ({}; .[$r.addr.city // "none"] += 1)`, `[foreach .[] as $r ({}; .[$r.name] = true; length)]`, `reduce .[] as $r (0; . + ($r.score // 0)) | . * 100 | round / 100`, `[foreach .[] as {name: $n, tags: [$first]} (0; . + 1; "\\(.):\\($n):\\($first)")]`, `reduce .[] as {addr: {city: $c}} ([]; . + [$c])`, `reduce to_entries[] as {key: $i, value: {name: $n}} ({}; .[$n] = $i)`, `reduce .[] as $r ([]; if $r.active then . + [$r.age] else . end) | add // 0`, `[foreach .[] as $r (null; $r.age - (. // 0))]`, `reduce .[] as $r ({}; . * {($r.name): {age: $r.age}})`]));
  // conditionals, alternatives, errors, limits
  add('cond', 'num', 'any', () => R.pick([`if ${NP()} then "yes" else "no" end`, `if ${NP()} then ${NN()} end`, `if ${NP()} then "a" elif ${NP()} then "b" else "c" end`, `try (if ${NP()} then error("bad \\(.)") else . end) catch .`, `[limit(${R.int(0, 4)}; range(.))]`, `[range(.)] | length`, `[range(0; .; 2)]`, `first(range(.; . + 5) | select(. % 3 == 0))`, `until(. > ${R.int(20, 90)}; . * 2 + 1)`, `[while(. < ${R.int(10, 60)}; . * 2 + 1)]`, `[limit(${R.int(1, 5)}; repeat(. + 1))]`, `[recurse(if . < ${R.int(3, 9)} then . + 1 else empty end)]`, `[recurse(. + ${P()}; . < ${R.int(10, 30)})]`, `(if . > 0 then . else null end) // "non-positive"`, `[., null, false] | map(. // "alt")`, `[(., 1, null) | select(. != null)]`, `label $out | (., . + 1, . + 2) | if . > ${K()} then ., break $out else . end`, `[label $f | range(.; . + 10) | if . % 4 == 0 then break $f else . end]`, `[.[]?]`, `(.a)? // "no a"`, `try .a catch "caught"`, `try error catch .`, `try error({code: .}) catch .code`, `[1, 2, 3] | .[${I()}] // "none"`, `if . then 1 else 2 end`, `if . == 0 then "zero" elif . < 0 then "neg" elif . < 10 then "small" else "big" end`, `[range(${R.int(1, 5)})] | map(if . % 2 == 0 then "even" else "odd" end)`, `isempty(range(.))`, `[limit(3; range(.; . + 100) | select(${NP()}))]`, `nth(${R.int(0, 4)}; range(.; . + 10))`, `[range(.; . + 3)] | map(${NN()})`, `[first(range(.; 100)), last(range(.; . + 4))]`, `. as $n | [range(1; 6)] | map(select($n % . == 0))`, `[range(${R.int(0, 4)})] | map(. as $i | try (if $i == 2 then error("two") else $i end) catch "c")`, `try (. / 0) catch .`, `try (. % 0) catch .`, `try ("a" + .) catch .`, `try ([.] | implode | error) catch length`, `(. / 0)? // "div"`, `[(. / (0, 1, 2))?]`, `[.[]?, "after"]`, `try error("x\\(.)") catch (. | ascii_upcase)`, `if (. > 0 and . < 10) or . == 100 then "in" else "out" end`, `[if (. > 5, . < 3) then "t" else "f" end]`, `(select(. > ${K()}) | "selected") // "rejected"`, `[select(${NP()}), select(${NP()})] | length`, `first(empty) // "nothing"`, `[limit(${R.int(-1, 2)}; ., ., .)]`, `[., .] | first, last`, `def f: if . > 100 then . else (. * 2 + 1 | f) end; f`]));
  add('cond', 'amix', 'any', () => R.pick(['map(. // "alt")', 'map(if . then "t" else "f" end)', 'map(.a?)', '[.[] | .a?]', 'map(try .a catch "err")', 'map(try length catch "err")', 'map(length?)', '[.[] | length?]', 'map(try (. + 1) catch "err")', '[.[] | (. + 1)?]', 'map(try keys catch "no keys")', 'map(try .[0] catch "no index")', '[.[] | .[0]?]', 'map(try tonumber catch null)', 'map(try (tostring | tonumber) catch "nan")', 'map(try ascii_upcase catch .)', '[.[] | numbers, strings]', '[.[] | select(type == "number" or type == "boolean")]', 'map(type == "string")', 'map(if type == "number" then . + 1 elif type == "string" then length elif type == "array" then length else null end)', 'map(select(. != null and . != false))', 'map(values)', '[.[] | values]', 'map(not)', 'any, all', 'map(. == null)', '.[0] // "empty"', 'first(.[] | numbers) // "no number"', 'first(.[] | strings) // "no string"', '[.[] | select(type == "array") | length]', '[.[] | objects | keys]', '[.[] | arrays | add]', 'map(try add catch "x")', 'map(try (. | sort) catch "unsortable")', 'map(try has("a") catch false)', 'map(try has(0) catch false)', 'map(try (. | not | not) catch "x")', '[limit(2; .[] | select(. != null))]', 'map([., type])', 'map(try error catch .) == .', 'map(try error("e: \\(type)") catch .)', 'map(try (if type == "number" then error({n: .}) else . end) catch .n)', '[.[] | try (if . == null then error("null!") else . end) catch "caught"]', 'try map(if . == null then error("null!") else . end) catch .', '[.[] | (.a // .[0]? // .)]', 'map(.. | numbers) | add', '[.[] | [..] | length]', 'map(tojson | length)', 'map(tostring)', 'map(@text)', 'map(try @csv catch "not a row")', 'map(try @sh catch "not shell")', 'map(try explode catch [])', 'map(try (. * 2) catch "x")', 'map(try (. - 1) catch "x")', 'map(try (. / 2) catch "x")', 'map(try -. catch "x")', 'map(try [.[]] catch "x")', 'map(try .[1:] catch "x")', 'map(try join(",") catch "x")', 'map(try flatten catch "x")', 'map(try to_entries catch "x")', 'map(try min catch "x")', 'map(try ([.] | implode) catch "x")', 'map(try test("a") catch "x")', 'map(try (. as [$a] | $a) catch "x")', 'map(try (. as {a: $a} | $a) catch "x")', 'map(try floor catch "x")', 'map(try ltrimstr("a") catch "x")', 'map(try split("a") catch "x")', 'map(try fromjson catch "x")', 'map(try (.[0] = 1) catch "x")', 'map(try (.a = 1) catch "x")', 'map(try del(.a) catch "x")', 'map(try [paths] catch "x")', 'map(try contains("a") catch "x")', 'map(try index("a") catch "x")', 'map(try utf8bytelength catch "x")', 'map(try [range(.)] catch "x")', 'map(try reverse catch "x")', 'map(try unique catch "x")', 'map(try map(.) catch "x")']));
  // formats
  add('format', 'str', 'str', () => fmt());
  add('format', 'str', 'str', () => `${fmt()} | ${fmt()}`);
  add('format', 'str', 'str', () => `${fmt()} "v=\\(.) [\\(${SS(1)})]"`);
  add('format', 'astr', 'any', () => R.pick(['@csv', '@tsv', '@sh', '@json', '@text', '@html', '@uri', '@base64', 'map(@base64)', 'map(@uri)', 'map(@html)', 'map(@sh)', 'map(@json)', 'map(@base64 | @base64d)', '@csv "row: \\(.)"', '@sh "cmd \\(.)"', '@tsv "\\(.)"', 'map(@uri "q=\\(.)") | join("&")', 'map(@html "<li>\\(.)</li>") | join("")', '[.[] | @json] | join(",")', 'map(@text) == .', '@json | fromjson == .', 'map(@base64 | length)', '@csv | split(",") | length', '@tsv | split("\\t") | length', 'map(@sh | length)', '[.[] | @sh "echo \\(.)"]', 'map("\\(.)" | @json)', 'map(tojson) == map(@json)', '@html "<p>\\(.[0] // "")</p>"']));
  add('format', 'anum', 'any', () => R.pick(['@csv', '@tsv', '@sh', '@json', '@text', '@html', '@uri', '@base64', 'map(@text)', 'map(@json)', 'map(@sh)', '@csv "\\(.)"', 'map(tostring) | @csv', 'map([., . * 2] | @csv)', 'map([., "x"] | @tsv)', '[., .] | map(@csv) | join("\\n")', 'map(@base64)', 'map(@uri)', '@sh "run \\(.)"', 'map(. / 3) | @csv', 'map(. * 1.1) | @tsv', '"\\(.)"', '"sum=\\(add) n=\\(length)"', 'map("<\\(.)>") | join("")', '@json "\\(.)" | fromjson | length', '@text "\\(.[0])-\\(.[1])"', 'map(. * 1000000000000) | @text']));
  add('format', 'arec', 'any', () => R.pick(['map([.name, .age] | @csv)', 'map([.name, .age, .score] | @tsv)', 'map([.name, .active] | @sh)', '.[0] | @json', '.[0] | @text | length', 'map(.name | @base64)', 'map(.name | @uri)', 'map(.name | @html)', 'map(@html "<b>\\(.name)</b> \\(.age)")', 'map(@uri "name=\\(.name)&age=\\(.age)")', 'map(@sh "useradd \\(.name) \\(.tags)")', 'map(@csv "\\([.name, .age])")', 'map(.tags | @csv)', 'map(.tags | @sh)', 'map(.tags | @tsv)', 'map(@json "\\(.tags)")', 'map(@base64 "\\(.name):\\(.age)")', 'map(@text "\\(.name) is \\(.age)")', 'map([.name, .tags] | @csv)?', 'map(try ([.name, .addr] | @csv) catch .)', 'map(try (.addr | @sh) catch .)', 'map([.name, .score] | @csv)', '(map(keys) | add | unique) as $cols | map(. as $r | $cols | map($r[.] | if type == "array" or type == "object" then tojson else . end) | @csv)', 'map(to_entries | map("\\(.key)=\\(.value | tostring | @uri)") | join("&"))', 'map(.name | @sh "echo \\(.)")', 'map(.addr.zip // "" | @base64)', 'map([.name] | @tsv) | join("\\n") | @base64 | @base64d']));
  // regular expressions (ASCII subjects only, patterns within the subset the brief allows)
  const RE = () => R.pick(['a', 'e', '[aeiou]', '[a-c]+', '\\\\d+', '\\\\w+', '\\\\s+', '^[a-z]', '[a-z]$', '^.', '.$', 'an', 'a.', 'p+', '(a|e)', '[^a-z]', '[A-Z]', '\\\\b\\\\w', 'e?r', 'r{1,2}', '.{2}', '[aeiou]{2}', '^\\\\w+$', 'a|i|u', '-', ' ', '\\\\.', 'x*', '[0-9]', '(?<v>[aeiou])', '(?<c>[b-df-hj-np-tv-z])(?<v>[aeiou])', '(\\\\w)(\\\\w)', '^(?<first>\\\\w)', '(?<n>\\\\d+)', 'l+', '.+?', 'a.*?e', '\\\\w{3,}']);
  const FL = () => R.pick(['', '', '', '; "g"', '; "i"', '; "gi"', '; "x"', '; null', '; "n"', '; "gn"']);
  add('regex', 'astr1', 'any', () => `test("${RE()}"${FL()})`);
  add('regex', 'astr1', 'any', () => `[match("${RE()}"${FL()}) | [.offset, .length, .string]]`);
  add('regex', 'astr1', 'any', () => `[match("${RE()}"; "g") | .captures | map(.string)]`);
  add('regex', 'astr1', 'any', () => `[match("${RE()}"${FL()})]`);
  add('regex', 'astr1', 'any', () => `[capture("${RE()}"${FL()})]`);
  add('regex', 'astr1', 'any', () => `[scan("${RE()}")]`);
  add('regex', 'astr1', 'any', () => `[scan("${RE()}"; "${R.pick(['i', 'g', 'x', 'gi'])}")]`);
  add('regex', 'astr1', 'any', () => `[splits("${RE()}"${R.pick(['', '', '; "g"', '; "i"', '; null'])})]`);
  add('regex', 'astr1', 'any', () => `split("${RE()}"; ${R.pick(['null', '"g"', '"i"', '"gi"'])})`);
  add('regex', 'astr1', 'str', () => `sub("${RE()}"; ${R.pick(['"_"', '""', '"<>"', '"\\\\(.)"', 'W'])}${R.pick(['', '', '; "g"', '; "i"', '; "gi"'])})`.replace('W', W()));
  add('regex', 'astr1', 'str', () => `gsub("${RE()}"; ${R.pick(['"_"', '""', '"<>"', '"*"', 'W'])}${R.pick(['', '', '', '; "i"', '; "x"'])})`.replace('W', W()));
  add('regex', 'astr1', 'str', () => `gsub("(?<m>${R.pick(['[aeiou]', '[a-z]', '\\\\w', '\\\\d', '[A-Z]', '.', 'an?', '[b-d]+'])})"; ${R.pick(['"[\\(.m)]"', '.m | ascii_upcase', '"\\(.m)\\(.m)"', '.m + "-"', '"\\(.m | length)"', '(.m | explode | map(tostring) | join("."))'])})`);
  add('regex', 'astr1', 'str', () => `sub("(?<a>${R.pick(['\\\\w', '[a-z]+', '.'])})(?<b>${R.pick(['\\\\w', '[a-z]', '.', '\\\\d*'])})"; "\\(.b)\\(.a)"${R.pick(['', '; "g"'])})`);
  add('regex', 'astr1', 'any', () => `[test("${RE()}"), test("${RE()}"; "i")]`);
  add('regex', 'astr1', 'any', () => `[match("${RE()}"; "g")] | length`);
  add('regex', 'astr1', 'any', () => `[match("${RE()}"; "g").string] | unique`);
  add('regex', 'astr1', 'any', () => `capture("${R.pick(['(?<head>^\\\\w*)(?<tail>.*)', '(?<a>[a-z]*)(?<d>\\\\d*)', '(?<w1>\\\\w+)\\\\W*(?<w2>\\\\w*)', '(?<x>z)?(?<rest>.*)'])}")`);
  add('regex', 'astrs1', 'any', () => `map(test("${RE()}"${FL()}))`);
  add('regex', 'astrs1', 'any', () => `map(select(test("${RE()}")))`);
  add('regex', 'astrs1', 'any', () => `map(sub("${RE()}"; "_"))`);
  add('regex', 'astrs1', 'any', () => `map(gsub("${RE()}"; ""))`);
  add('regex', 'astrs1', 'any', () => `map([scan("${RE()}")] | length)`);
  add('regex', 'astrs1', 'any', () => `map([match("${RE()}"; "g").offset])`);
  add('regex', 'astrs1', 'any', () => `[.[] | capture("${R.pick(['(?<first>.)(?<rest>.*)', '(?<l>[a-zA-Z]+)', '(?<d>\\\\d+)', '(?<a>\\\\w)\\\\W(?<b>\\\\w)'])}")]`);
  add('regex', 'astrs1', 'any', () => `map(split("${RE()}"; "g") | length)`);
  add('regex', 'astrs1', 'any', () => `[.[] | select(test("${RE()}"; "i")) | ascii_upcase]`);
  add('regex', 'astrs1', 'any', () => `join(" ") | [scan("${RE()}")] | length`);
  add('regex', 'astrs1', 'any', () => `join(",") | gsub("${RE()}"; "#")`);
  // destructuring
  add('destructure', 'arec', 'any', () => R.pick(['.[] as {name: $n, age: $a} | "\\($n) \\($a)"', '[.[] as {name: $n, age: $a} | {($n): $a}] | add', '[.[] as {$name, $age} | [$name, $age]]', '[.[] as {name: $n, tags: [$t]} | [$n, $t]]', '[.[] as {name: $n, tags: [$t1, $t2]} | {$n, $t1, $t2}]', '[.[] as {addr: {city: $c}} | $c]', '[.[] as {addr: {$city, $zip}} | [$city, $zip]]', '[.[] as {$name, addr: {city: $c}} | "\\($name)@\\($c)"]', '. as [$first] | $first.name', '. as [$a, $b] | [$a.age, $b.age]', '. as [$a, $b] | ($a.age // 0) + ($b.age // 0)', '. as [{name: $n1}, {name: $n2}] | [$n1, $n2]', '. as [{tags: [$t]}] | $t', '[.[] as {age: $a, score: $s} | $a + ($s // 0)]', '[.[] as {$active, $name} | select($active) | $name]', '[.[] | . as {name: $n} | $n | length]', '[.[] | [.name, .age] as [$n, $a] | {$n, $a}]', '[.[] | to_entries[] as {key: $k, value: $v} | select($v == null) | $k]', '[.[] as {tags: $t} | $t[] as $tag | $tag] | unique', '[.[] as {("name"): $n} | $n]', '[.[] as {"age": $a} | $a] | add', '"age" as $k | [.[] as {($k): $v} | $v]', '[.[] as {$tags} | $tags | length]', '[.[] as {name: $n, name: $m}? | [$n, $m]]', '[.[] as {$addr} | $addr | type]', '[.[] as {addr: {zip: $z}} | $z // "none"]', '[.[] as [$x] ?// {name: $x} | $x]', '[.[] as {nope: {deep: $x}} ?// {name: $x} | $x]', '[.[] as {tags: [$x]} ?// $x | $x | type]', '[(.[] | .tags) as [$a, $b] | {$a, $b}]', '[.[] | .tags as [$h] | $h // "none"]', '[.[] as {name: $n} | .[] as {name: $m} | select($n < $m) | [$n, $m]] | length', '[.[] as $r | $r | keys | length]', '. as [$h] | [.[] | select(.age > $h.age) | .name]', '(map(.age) | add / length) as $avg | [.[] as {$name, $age} | select($age > $avg) | $name]', '[to_entries[] as {key: $i, value: {name: $n}} | "\\($i):\\($n)"]', '[.[] as {name: $n, age: $a} | $__loc__.line, $n][0:2]', 'reduce .[] as {age: $a, active: $on} (0; if $on then . + $a else . end)', '[foreach .[] as {name: $n} (0; . + 1; [., $n])]', '.[0] as {name: $n, tags: $t} | {$n, $t}', '.[0] as {$name, $nope} | [$name, $nope]', '.[-1] as {addr: {city: $c}} | $c', '[.[] as {name: $n} | $n] == map(.name)', '. as [$a] ?// $a | $a | type', '. as {a: $a} ?// [$a] | $a | type', '.[0] as [$a] ?// {name: $a} | $a', '[.[] as {score: $s} | $s // "n/a"]', '[.[] as {$score} | $score | values]', '[.[] as {name: $n, age: $a} | select($a % 2 == 0) | $n | ascii_upcase]']));
  add('destructure', 'anest', 'any', () => R.pick(['. as [$a, $b] | [$a, $b]', '. as [$a] | $a', '. as [[$a]] | $a', '. as [[$a, $b], $c] | [$a, $b, $c]', '. as [$a, [$b]] | [$a, $b]', '. as [$a, $b, $c, $d, $e] | [$e, $d, $c, $b, $a]', '[.[] as [$x] | $x]', '[.[] as [$x, $y] | [$y, $x]]', '[.[] as [$x] ?// $x | $x]', '[.[] as [$x, $y] ?// $x | [$x, $y]]', '[.[] as [[$x]] ?// [$x] ?// $x | $x]', '[.[] | . as [$h] ?// $h | $h]', '[.[] as $x | $x | type]', '. as [$a, $b] | ($a | type), ($b | type)', '[.[] | arrays | . as [$a, $b] | $a]', '[.[] | numbers as $n | $n * 2]', '. as [$first] | [.[1:][] | [$first, .]] | length', '[.[] as [$a] | $a | numbers]', 'try (. as [[$a]] | $a) catch .', 'try ([.[] as [$x] | $x]) catch .', 'try ([.[] as {a: $x} | $x]) catch .', '[.[] as {a: $x}? | $x]', '[.[] as [$x] ?// {a: $x} ?// $x | [$x]] | length', '. as [$a] | . as [$_, $b] | [$a, $b] | map(type)', '[to_entries[] as {key: $k, value: [$v]} ?// {key: $k, value: $v} | [$k, $v]]', '[.[] | . as [$a, $b] ?// $a | ($a // 0) | numbers]', 'reduce .[] as [$a] ?// $a (0; . + 1)?', '[foreach .[] as [$a] ?// $a (0; . + 1)]?', '. as [$x, $y] | {$x, $y} | keys', '[.[] as [$a, [$b]] ?// [$a] ?// $a | [$a, $b] | map(type)]']));
  // slices
  add('slice', 'anum', 'any', () => R.pick([`.[${I()}:${I()}]`, `.[${I()}:]`, `.[:${I()}]`, `.[${K()}:${K()}]`, `.[${I()}:${I()}] | length`, `[.[${I()}:], .[:${I()}]]`, `.[${I()}:][${I()}]`, `.[${I()}:][${I()}:]`, `.[:${I()}][${I()}:]`, `.[null:${I()}]`, `.[${I()}:null]`, `.[${R.int(-20, 20)}:${R.int(-20, 20)}]`, `.[1.5:${K()}]`, `.[${K()}:3.5]`, `.[-1:] + .[:1]`, `.[length / 2 | floor:]`, `.[:length / 2]`, `. as $a | [range(0; length; 2)] | map($a[.:. + 2])`, `[.[${I()}:${I()}][]] | add`, `.[${I()}:${I()}] | map(. * 2)`, `.[${I()}:${I()}] = [0]`, `.[${I()}:] |= map(-.)`, `del(.[${I()}:${I()}])`, `del(.[:${I()}])`, `del(.[${I()}:])`, `.[${I()}:${I()}] == .`, `[.[2:4], .[4:2], .[-2:], .[:-2]]`, `.[1:] | .[1:] | .[1:]`, `[limit(3; .[1:][])]`, `path(.[${I()}:${I()}])`, `[path(.[${I()}:][])]`, `.[${I()}:${I()}] | first // "none"`, `to_entries | .[${I()}:${I()}] | map(.key)`, `try .["a":] catch .`, `try .[:"b"] catch .`, `.[:${I()}] + ["|"] + .[${I()}:]`, `[.[${I()}], .[${I()}:${I()}][0]]`, `.[${R.int(5, 9)}:]`, `.[:${R.int(-9, -5)}]`, `.[0:0], .[0:1], .[1:0]`]));
  add('slice', 'str', 'any', () => R.pick([`.[${I()}:${I()}]`, `.[${I()}:]`, `.[:${I()}]`, `.[${I()}:${I()}] | length`, `[.[${I()}:], .[:${I()}]]`, `.[${I()}:][${I()}:]`, `.[:${I()}][${I()}:]`, `.[null:${I()}]`, `.[${I()}:null]`, `.[${R.int(-20, 20)}:${R.int(-20, 20)}]`, `.[1.5:3.5]`, `.[-1:] + .[:1]`, `.[:length / 2] + "|" + .[length / 2:]`, `. as $s | [range(0; length; 2)] | map($s[.:. + 2])`, `. as $s | [range(length)] | map($s[.:. + 1]) | reverse | join("")`, `.[${I()}:${I()}] | ascii_upcase`, `.[${I()}:${I()}] | explode`, `.[${I()}:] | utf8bytelength`, `[.[0:1], .[-1:]] | join("")`, `.[1:] | .[1:] | .[:-1]`, `(.[:1] | ascii_upcase) + .[1:]`, `.[${I()}:${I()}] == .`, `try .["a":] catch .`, `try (.[1:] = "x") catch .`, `try .[0] catch .`, `[.[2:4], .[4:2], .[-2:], .[:-2]]`, `.[${R.int(5, 9)}:]`, `.[:${R.int(-9, -5)}]`, `.[0:0], .[0:1], .[1:0]`, `.[length - 1:]`, `.[:${I()}] | length <= (. | length)`, `[.[${I()}:${I()}], .[${I()}:${I()}]] | map(length)`, `.[1:-1]`, `.[-3:-1]`, `.[2:][:2]`, `split("")[${I()}:${I()}] | join("")`]));
  // user-defined functions
  add('def', 'anum', 'any', () => R.pick([`def f: ${NN()}; map(f)`, `def f: ${NN()}; def g: ${NN()}; map(f | g)`, `def f($k): . + $k; map(f(${K()}))`, `def f(g): [.[] | g]; f(${NN()})`, `def f(g; h): map(g) | map(h); f(${NN()}; ${NN()})`, `def keep(p): map(select(p)); keep(${NP()})`, `def sum: reduce .[] as $x (0; . + $x); sum`, `def mean: if length == 0 then null else add / length end; mean`, `def sq: . * .; map(sq) | add`, `def f: if length == 0 then 0 else .[0] + (.[1:] | f) end; f`, `def rev: if length == 0 then [] else (.[1:] | rev) + [.[0]] end; rev`, `def mymax: reduce .[] as $x (null; if . == null or $x > . then $x else . end); mymax`, `def count(p): [.[] | select(p)] | length; count(${NP()})`, `def f($a; $b): map(. * $a + $b); f(${K()}; ${K()})`, `def apply(f; $n): if $n == 0 then . else f | apply(f; $n - 1) end; map(apply(${NN(1)}; ${R.int(0, 3)}))`, `def twice(f): f | f; map(twice(${NN(1)}))`, `def clamp($lo; $hi): if . < $lo then $lo elif . > $hi then $hi else . end; map(clamp(${R.int(-3, 3)}; ${R.int(4, 15)}))`, `def f: def g: ${NN(1)}; g | g; map(f)`, `def f(x): x as $v | $v + 1; [.[] | f(., . * 2)]`, `def pairs: . as $a | [range(length - 1) | [$a[.], $a[. + 1]]]; pairs`, `def take($n): .[:$n]; def drop($n): .[$n:]; [take(${R.int(0, 3)}), drop(${R.int(0, 3)})]`, `def sorted: if length < 2 then . else .[0] as $p | (.[1:] | map(select(. < $p)) | sorted) + [$p] + (.[1:] | map(select(. >= $p)) | sorted) end; sorted`, `def f(g): reduce .[] as $x (0; . + ($x | g)); f(${NN(1)})`, `def f(g): [foreach .[] as $x (0; . + ($x | g))]; f(${NN(1)})`, `def f: . as [$h] | if length == 0 then "empty" else $h end; f`, `def addk($k): map(. + $k); addk(1) | addk(${K()})`, `def f(p): if any(.[]; p) then "some" elif length == 0 then "none at all" else "none" end; f(${NP()})`, `def gcd($a; $b): if $b == 0 then $a else gcd($b; $a % $b) end; map(floor | fabs) | reduce .[] as $x (0; gcd(.; $x))`, `def f: map(${NN(1)}); def g: f | f; g`, `def idx(f): to_entries | map(select(.value | f) | .key); idx(${NP()})`, `def f: length; def f(x): x; [f, f(first // "none")]`, `def f(x): x; def g(x): f(x) + f(x); map(g(${NN(1)}))`, `. as $all | def above($t): map(select(. > $t)); above($all | add // 0 | . / ((length | if . == 0 then 1 else . end)))`, `def f($x): [$x, ($x | type)]; f(.[0], length)`, `def loop: if length > 3 then .[1:] | loop else . end; loop`, `def tails: if length == 0 then [[]] else [.] + (.[1:] | tails) end; tails | map(length)`, `def chunk($n): if length <= $n then [.] else [.[:$n]] + (.[$n:] | chunk($n)) end; chunk(${R.int(1, 3)})`, `def zip($b): . as $a | [range([($a | length), ($b | length)] | min)] | map([$a[.], $b[.]]); zip(reverse)`, `def flip(f; g): g | f; map(flip(${NN(1)}; ${NN(1)}))`, `def f: label $done | .[] | if ${NP()} then ., break $done else empty end; [f]`]));
  add('def', 'arec', 'any', () => R.pick([`def adult: .age >= 18; map(select(adult) | .name)`, `def label: "\\(.name) (\\(.age))"; map(label)`, `def by(f): group_by(f) | map({k: (.[0] | f), n: length}); by(.active)`, `def pluck(f): map(f); pluck(.name), pluck(.age)`, `def total(f): map(f) | add; total(.age)`, `def has_tag($t): .tags | index($t) != null; map(select(has_tag("red")) | .name)`, `def city: .addr.city // "unknown"; map(city) | unique`, `def older($n): map(select(.age > $n)); older(${R.int(5, 50)}) | length`, `def top(f): max_by(f) | f; top(.age), top(.name)`, `def fmt($sep): [.name, (.age | tostring)] | join($sep); map(fmt("${R.pick([':', ' - ', '/'])}"))`, `def summary: {n: length, ages: map(.age), names: (map(.name) | join(","))}; summary`, `def f(p): map(select(p)) | length; [f(.active), f(.active | not)]`, `def ages: map(.age); def avg: add / length; ages | avg`, `def tagcount: [.[].tags[]] | group_by(.) | map({(.[0]): length}) | add // {}; tagcount`, `def idx: to_entries | map(.value + {i: .key}); idx | map([.i, .name])`, `def f(g): [.[] | g] | unique; f(.active), f(.tags | length)`, `def score: .score // 0; sort_by(score) | map(score)`, `def rename(f): map(.name |= f); rename(ascii_upcase) | map(.name)`, `def f($field): map(.[$field]); f("name", "age")`, `def cmp(f; $v): map(select(f == $v)) | length; cmp(.active; true)`, `def first_or($d): if length == 0 then $d else .[0] end; map(.tags | first_or("none"))`, `def nest: {name, sub: (if .addr then .addr | {name: .city} else null end)}; map(nest)`]));
  // streams of several outputs, long mixed pipelines get their stages from every topic
  add('mixed', 'any', 'any', () => R.pick(['type', 'tojson', 'tostring', 'tojson | length', '[., .] | length', '[..] | length', '. == .', 'tojson | fromjson == .', 'try length catch "no length"', 'try keys catch "no keys"', '[.] | first', 'if type == "array" then length elif type == "object" then keys else . end', '{v: .} | .v', '[., null] | map(. // "alt")', 'try (. + .) catch .', 'try (. * 2) catch .', 'try -. catch .', '(.[0])? // "no first"', '(.a)? // "no a"', 'try tonumber catch "not a number"', '@json', '@text | length', 'try @csv catch .', 'try @sh catch .', '[.[]?] | length', '[.. | scalars] | length', 'try (tostring | ascii_upcase) catch .', '. as $v | [$v, $v] | unique | length', 'not', '., type', '[type, (tojson | length)]', 'try has("a") catch .', 'try has(0) catch .', 'try add catch .', 'try sort catch .', 'try reverse catch .', 'try flatten catch .', 'try to_entries catch .', 'try first catch .', 'try min catch .', 'try unique catch .', 'try join(",") catch .', 'try map(type) catch .', 'try (.[1:]) catch .', 'try explode catch .', 'try floor catch .', 'try [paths] catch .', 'try ([tostream] | length) catch .', 'try (. as [$a] | $a) catch .', 'try (. as {a: $a} | $a) catch .', 'try error catch .', 'try error("wrapped: \\(type)") catch .']));
  return S;
}

const INPUT_FOR = { num: 'num', str: 'str', anum: 'anum', astr: 'astrs', arec: 'arec', rec: 'rec', doc: 'doc', amix: 'amix', anest: 'anest', obj: 'obj', any: 'any', astr1: 'astr', astrs1: 'astrs1' };

// name, topics its first stage must come from, how many stages, the share of mismatched stages
const GROUPS = [
  ['gen-arith', ['arith'], [1, 3], 0.05],
  ['gen-string', ['string'], [1, 3], 0.05],
  ['gen-array', ['array'], [1, 3], 0.05],
  ['gen-object', ['object'], [1, 2], 0.04],
  ['gen-select', ['select'], [1, 3], 0.04],
  ['gen-sort', ['sort'], [1, 2], 0.04],
  ['gen-reduce', ['reduce'], [1, 2], 0.04],
  ['gen-path', ['path'], [1, 2], 0.05],
  ['gen-assign', ['assign'], [1, 2], 0.05],
  ['gen-cond', ['cond'], [1, 2], 0.05],
  ['gen-format', ['format'], [1, 2], 0.04],
  ['gen-regex', ['regex'], [1, 2], 0.0],
  ['gen-destructure', ['destructure'], [1, 2], 0.04],
  ['gen-slice', ['slice'], [1, 2], 0.05],
  ['gen-def', ['def'], [1, 1], 0.0],
  ['gen-mixed', null, [3, 6], 0.08],
  ['gen-errors', null, [2, 4], 0.45],
];

function generate(seed, perGroup) {
  const out = {};
  for (const [name, topics, [lo, hi], wrong] of GROUPS) {
    // One generator per group, so that changing one group's size or grammar leaves the others' cases alone.
    const R = rng(seed + name.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7));
    const IN = inputs(R);
    const G = grammar(R);
    const S = stages(R, G);
    const list = [];
    const seen = new Set();
    while (list.length < perGroup) {
      const first = R.pick(S.filter((s) => (topics ? topics.includes(s.t) : s.t !== 'regex')));
      let type = first.in;
      const kind = INPUT_FOR[type];
      let value;
      if (kind === 'astrs1') value = Array.from({ length: R.int(1, 5) }, () => R.pick(ASCII_WORDS));
      else value = IN[kind]();
      const parts = [first.g()];
      type = first.out;
      const n = R.int(lo, hi);
      for (let i = 1; i < n; i++) {
        let pool = S.filter((s) => s.t !== 'regex' && (s.in === type || (type === 'any' && s.t === 'mixed') || s.in === 'any'));
        if (R.chance(wrong) || !pool.length) pool = S.filter((s) => s.t !== 'regex');
        const st = R.pick(pool);
        parts.push(st.g());
        type = st.out;
      }
      let filter = parts.map((p, i) => (i < parts.length - 1 && /, /.test(p) && !/^[[{(]/.test(p) ? `(${p})` : p)).join(' | ');
      const w = R.int(0, 19);
      if (w === 0) filter = `[${filter}]`;
      else if (w === 1) filter = `try (${filter}) catch .`;
      else if (w === 2) filter = `[(${filter})?]`;
      else if (w === 3) filter = `(${filter}) as $v | [$v | type, $v]`;
      else if (w === 4) filter = `first(${filter})`;
      else if (w === 5) filter = `[limit(2; ${filter})]`;
      const inputsText = name === 'gen-mixed' && R.chance(0.15) ? `${JSON.stringify(value)}\n${JSON.stringify(IN[kind] ? IN[kind]() : value)}` : JSON.stringify(value);
      const key = `${filter}\u0001${inputsText}`;
      if (seen.has(key) || filter.length > 420) continue;
      seen.add(key);
      list.push([inputsText, filter]);
    }
    out[name] = list;
  }
  return out;
}

module.exports = { generate, GROUPS };
