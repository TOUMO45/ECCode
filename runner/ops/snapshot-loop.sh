#!/bin/bash
# Keep a git mirror of every live chain workspace, so each item's committed work survives the
# benchmark removing the workspace when the chain ends.
while :; do
  for d in /tmp/rb/eccode-chain-without-*; do
    [ -d "$d/.git" ] || continue
    m=/home/user/harness/snapshots/$(basename "$d").git
    if [ -d "$m" ]; then git -C "$m" fetch -q "$d" '+refs/heads/*:refs/heads/*' '+refs/harness/*:refs/harness/*' 2>/dev/null; else git clone -q --mirror "$d" "$m" 2>/dev/null; fi
  done
  sleep 15
done
