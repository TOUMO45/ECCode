#!/usr/bin/env python3
# What a "slice pack" would have cost on a replay's real builder conversations (PROTOCOL A50).
# Pack = the current text of the slice's planned files and of the files planned for the slices it
# comes after, put in the slice task. A read turn whose every target is in the pack is dropped,
# with its output; every kept turn pays the pack. Sizes: replay-start for files that existed, the
# final product for files made later (an approximation). Tokens = characters / 4. Zero model calls.
#   pack-estimate.py <workspace> <transcript.jsonl>
import json, os, re, subprocess, sys
ws, tr = sys.argv[1], sys.argv[2]
plan = {s['id']: s for s in json.load(open(os.path.join(ws, '.eccode/plan/plan.json')))['slices']}
def size(path):
    for ref in ('replay-start', 'HEAD'):
        r = subprocess.run(['git', '-C', ws, 'cat-file', '-s', f'{ref}:{path}'], capture_output=True, text=True)
        if r.returncode == 0: return int(r.stdout)
    return 0
def rel(p):
    p = p.strip('\'"')
    m = re.search(r'/replay-tail-[^/]+/(.*)', p)
    return m.group(1) if m else p.lstrip('./')
def targets(b):
    i = b.get('input') or {}
    if b.get('name') == 'str_replace_based_edit_tool':
        return [rel(i.get('path', ''))] if i.get('command') == 'view' else None
    c = re.sub(r'^\s*cd \S+ &&\s*', '', str(i.get('command', '')))
    if re.search(r'with-app|smoke-run|cat\s*>|<<|\|\s*tee|>\s*\S', c): return None
    out = []
    for part in re.split(r'&&|;', c):
        w = part.split()
        if not w: continue
        if w[0] in ('cat', 'head', 'tail', 'sed', 'grep', 'wc', 'nl'):
            out += [rel(x) for x in w[1:] if not x.startswith('-') and ('/' in x or re.search(r'\.\w+$', x)) and not re.search(r'[\\^$*\[]', x)]
        elif w[0] in ('ls', 'find', 'echo'): continue
        else: return None
    return out or None
ev = [json.loads(l) for l in open(tr)]
step = None; total_old = total_new = 0; rows = []
for e in ev:
    if e['type'] == 'start':
        step = re.sub(r'^slice-', '', str(e.get('step') or '')); sl = plan.get(step)
        files = set(sl['files']) if sl else set()
        for a in (sl or {}).get('after', []): files |= set(plan[a]['files'])
        files = {f for f in files if size(f)}
        pack = sum(size(f) for f in files) // 4
        st = dict(step=step, pack=pack, nfiles=len(files), turns=0, dropped=0, old=0, new=0, freed=0)
        rows.append(st); files_cur = files; continue
    if e['type'] != 'response' or not e.get('usage') or step is None: continue
    u = e['usage']; inp = u.get('input_tokens', 0) + u.get('cache_read_input_tokens', 0)
    st['turns'] += 1; st['old'] += inp
    tu = [b for b in e.get('content') or [] if b.get('type') == 'tool_use']
    ts = [targets(b) for b in tu]
    if tu and all(t is not None and set(t) <= files_cur for t in ts):
        st['dropped'] += 1
        st['freed'] += sum(size(f) for t in ts for f in t) // 4 + 60   # its output and call, from then on
        continue
    st['new'] += max(inp - st['freed'], 0) + st['pack']
for st in rows:
    total_old += st['old']; total_new += st['new']
    print(f"{st['step']:5s} files {st['nfiles']:2d} pack {st['pack']:6d} tok  turns {st['turns']:3d} dropped {st['dropped']:3d}  input {st['old']/1e6:.2f}M -> {st['new']/1e6:.2f}M")
print(f"total input {total_old/1e6:.2f}M -> {total_new/1e6:.2f}M ({round((1-total_new/total_old)*100)}% less)")
