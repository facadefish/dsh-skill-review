# 按 dsh 版本安装 dsh-skill-review（POSIX shell）
#
#   sh install/install.sh                       # 自动探测并安装
#   sh install/install.sh --dry-run             # 只打印计划
#   sh install/install.sh --dsh-version 0.2.1   # 手动指定 dsh 版本
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$here/install.mjs" "$@"
