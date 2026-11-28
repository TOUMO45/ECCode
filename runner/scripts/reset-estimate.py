#!/usr/bin/env python3
# What a fresh conversation every K builder turns would have cost (PROTOCOL A50). Each turn's
# billed input = the slice's first-turn input (task + system) + a handoff note + the files the
# slice has touched so far (assumed read again, all of them, the pessimistic case) + what the run's
# own turns added since the reset (from the measured growth between turns). Each reset also pays
# one extra turn to read those files. Sizes: final product. Tokens = characters / 4. Zero model calls.
#   reset-estimate.py <workspace> <transcript.jsonl> [K ...]
import json, os, re, subprocess, sys
ws, tr = sys.argv[1], sys.argv[2]; Ks = [int(k) for k in sys.argv[3:]] or [15, 25, 40]
HANDOFF = 600
def size(p):
    r = subprocess.run(['git', '-C', ws, 'cat-file', '-s', f'HEAD:{p}'], capture_output=True, text=True)
    return int(r.stdout) // 4 if r.returncode == 0 else 0
def rel(p):
    m = re.search(r'/replay-tail-[^/]+/(.*)', p.strip('\'"')); return m.group(1) if m else p.strip('\'"').lstrip('./')
def touched(b):
    i = b.get('input') or {}
    if b.get('name') == 'str_replace_based_edit_tool': return {rel(i.get('path', ''))}
    c = str(i.get('command', '')); out = set()
    for m in re.finditer(r'(?:cat|head|tail|sed -n \S+|grep[^|;&]*?)\s+((?:[\w./-]+\.(?:js|pug|css|sql|json|md)\s*)+)', c):
        out |= {rel(x) for x in m.group(1).split()}
    for m in re.finditer(r'cat\s*>\s*([\w./-]+)', c): out.add(rel(m.group(1)))
    return out
slices = []
for l in open(tr):
    e = json.loads(l)
    if e['type'] == 'start': slices.append([])
    elif e['type'] == 'response' and e.get('usage') and slices:
        u = e['usage']; tu = [b for b in e.get('content') or [] if b.get('type') == 'tool_use']
        slices[-1].append((u.get('input_tokens', 0) + u.get('cache_read_input_tokens', 0), set().union(*[touched(b) for b in tu]) if tu else set()))
old = sum(i for s in slices for i, _ in s); res = {}
for K in Ks:
    new = 0
    for s in slices:
        base = s[0][0]; seen = set(); add = 0; at = base
        for t, (inp, fs) in enumerate(s):
            if t and t % K == 0:
                carry = sum(size(f) for f in seen); add = HANDOFF + carry; at = s[t - 1][0]
                new += base + HANDOFF + 200        # the extra turn that reads them back
            new += base + add + max(inp - at, 0)   # what the run's turns added since the reset
            seen |= {f for f in fs if f}
    res[K] = new
print(f"input {old/1e6:.2f}M; " + "; ".join(f"K={K}: {v/1e6:.2f}M ({round((1-v/old)*100)}% less)" for K, v in res.items()))
