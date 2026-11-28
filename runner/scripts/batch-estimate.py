#!/usr/bin/env python3
# The most that batching could save on a replay's builder conversations (PROTOCOL A50). Runs of
# back-to-back turns that only read (view, cat, sed -n, grep, ls...) or only write files are merged
# into the first turn of the run: the later turns' prompts are not sent; the content they add is
# the same. A ceiling: it assumes every such run was independent and the model batches all of it.
#   batch-estimate.py <transcript.jsonl>...
import json, re, sys
def kind(b):
    i = b.get('input') or {}
    if b.get('name') == 'str_replace_based_edit_tool': return 'read' if i.get('command') == 'view' else 'write'
    c = re.sub(r'^\s*cd \S+ &&\s*', '', str(i.get('command', '')))
    if re.search(r'with-app|smoke-run|curl |node |npm |npx ', c): return 'run'
    if re.search(r'cat\s*>|<<|tee ', c): return 'write'
    if re.match(r'\s*(cat|sed -n|head|tail|grep|ls|find|rg|wc|nl)\b', c): return 'read'
    return 'other'
for f in sys.argv[1:]:
    old = new = turns = kept = 0; prev = None
    for l in open(f):
        e = json.loads(l)
        if e['type'] == 'start': prev = None; continue
        if e['type'] != 'response' or not e.get('usage'): continue
        u = e['usage']; inp = u.get('input_tokens', 0) + u.get('cache_read_input_tokens', 0)
        ks = {kind(b) for b in e.get('content') or [] if b.get('type') == 'tool_use'}
        k = ks.pop() if len(ks) == 1 and ks <= {'read', 'write'} else None
        old += inp; turns += 1
        if k and k == prev: continue        # merged into the previous turn
        new += inp; kept += 1; prev = k
    name = re.sub(r'-pipeline.*', '', f.split('/')[-1])
    print(f"{name:28s} turns {turns:3d} -> {kept:3d}   input {old/1e6:.2f}M -> {new/1e6:.2f}M ({round((1-new/old)*100)}% less)")
