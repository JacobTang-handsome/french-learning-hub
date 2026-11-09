#!/bin/zsh
set -eu
cd -- "${0:A:h}"

hub_node="$(command -v node || true)"
if [[ -z "$hub_node" ]]; then
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]]; then hub_node="$candidate"; break; fi
  done
fi
if [[ -z "$hub_node" ]] || ! "$hub_node" -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22 || (major===22 && minor>=9) ? 0 : 1)'; then
  print '请先安装 Node.js 22.9 或更新版本，再双击启动。'
  read -r '?按回车关闭…'
  exit 1
fi
if ! "$hub_node" --env-file-if-exists=.env scripts/launch.mjs "$@"; then
  read -r '?启动未完成。按回车关闭…'
  exit 1
fi
