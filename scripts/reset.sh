#!/bin/sh
# Wipes everything Luka keeps on a Mac, so its next launch is a first start.
#
# The installed app files its data under its identifier. `bun tauri dev` runs
# the bare `Luka` binary instead, and WebKit files that window's storage
# (where the open project's autosave lives) under the binary's name.
set -e
for name in io.github.dejan.luka Luka; do
  rm -rf \
    "$HOME/Library/Application Support/$name" \
    "$HOME/Library/Caches/$name" \
    "$HOME/Library/WebKit/$name" \
    "$HOME/Library/HTTPStorages/$name"
done
